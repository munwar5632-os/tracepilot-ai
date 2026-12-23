import type { IncidentInvestigation, PrismaClient } from '../../generated/prisma/client.js';
import type { InvestigationKnowledge } from '@tracepilot/shared-types';
import { NotFoundError } from '../../lib/errors.js';
import type { AuditService } from '../audit/audit.service.js';
import { buildIncidentEvidencePacket, sanitizeEvidenceText } from './evidence-builder.js';
import { analyzeResponseSchema } from './investigation.validation.js';
import { isUniqueConstraintError } from '../../lib/prisma-errors.js';

export interface InvestigationScope {
  workspaceId: string;
  projectId: string;
  environmentId: string;
}

export interface FastApiAnalyzeResult {
  result: Record<string, unknown>;
  metadata: {
    requestId: string;
    provider: string;
    model: string;
    promptVersion: string;
    evidenceContractVersion: string;
    durationMs: number;
    promptTokens: number | null;
    outputTokens: number | null;
    retries: number;
  };
}

export type AnalyzeClientFn = (
  packet: unknown,
  requestId: string,
  scope?: InvestigationScope,
) => Promise<FastApiAnalyzeResult>;

export function investigationError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

const RETRYABLE_CODES = new Set(['PROVIDER_BUSY', 'PROVIDER_TIMEOUT', 'PROVIDER_UNAVAILABLE']);

export function createDefaultAnalyzeClient(options: {
  baseUrl: string;
  internalApiKey: string;
  timeoutMs?: number;
}): AnalyzeClientFn {
  return async (packet, requestId, scope) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 490_000);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Request-Id': requestId,
      };
      if (options.internalApiKey) {
        headers['X-Internal-Service-Token'] = options.internalApiKey;
      }
      if (scope) {
        headers['X-Workspace-Id'] = scope.workspaceId;
        headers['X-Project-Id'] = scope.projectId;
        headers['X-Environment-Id'] = scope.environmentId;
      }
      const res = await fetch(
        `${options.baseUrl.replace(/\/+$/, '')}/api/v1/investigations/analyze`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(packet),
          signal: controller.signal,
        },
      );
      const body: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const error = (body as { error?: { code?: unknown } } | null)?.error;
        const code =
          typeof error?.code === 'string'
            ? error.code
            : res.status >= 500
              ? 'PROVIDER_UNAVAILABLE'
              : 'INVALID_MODEL_OUTPUT';
        throw investigationError(code, `AI service returned HTTP ${res.status} (${code})`);
      }
      const parsed = analyzeResponseSchema.safeParse(body);
      if (!parsed.success) {
        throw investigationError('INVALID_MODEL_OUTPUT', 'AI response failed runtime validation');
      }
      const evidence = packet as {
        items?: { id: string }[];
        contractVersion?: string;
        knowledge?: InvestigationKnowledge;
      };
      const ids = new Set(evidence.items?.map((item) => item.id));
      const { result, metadata } = parsed.data;
      for (const item of [
        ...result.observed_facts,
        ...result.probable_causes,
        ...result.recommended_checks,
      ]) {
        const refs = item.evidence_ids;
        if (new Set(refs).size !== refs.length || refs.some((id) => !ids.has(id))) {
          throw investigationError(
            'INVALID_EVIDENCE_REFERENCE',
            'AI response cited invalid evidence',
          );
        }
      }
      const runbookIds = new Set(evidence.knowledge?.sources.map((source) => source.id));
      const inlineRefs = JSON.stringify(result).match(/\bK\d{3}\b/g) ?? [];
      if (inlineRefs.some((id) => !runbookIds.has(id))) {
        throw investigationError('INVALID_EVIDENCE_REFERENCE', 'AI response cited invalid runbook');
      }
      for (const check of result.recommended_checks) {
        const refs = check.runbook_ids ?? [];
        if (new Set(refs).size !== refs.length || refs.some((id) => !runbookIds.has(id))) {
          throw investigationError(
            'INVALID_EVIDENCE_REFERENCE',
            'AI response cited invalid runbook',
          );
        }
      }
      if (
        metadata.requestId !== requestId ||
        metadata.evidenceContractVersion !== evidence.contractVersion
      ) {
        throw investigationError(
          'INVALID_MODEL_OUTPUT',
          'AI response metadata did not match request',
        );
      }
      return { result, metadata };
    } catch (err) {
      if (controller.signal.aborted)
        throw investigationError('PROVIDER_TIMEOUT', 'AI request timed out');
      if (err instanceof TypeError)
        throw investigationError('PROVIDER_UNAVAILABLE', 'AI service unreachable');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createInvestigationService(deps: {
  prisma: PrismaClient;
  auditService: AuditService;
  aiBaseUrl?: string;
  aiInternalApiKey?: string;
  aiModel?: string;
  analyzeClient?: AnalyzeClientFn;
  retrieveKnowledge?: (
    scope: InvestigationScope,
    incidentId: string,
  ) => Promise<InvestigationKnowledge>;
  enqueueJob?: (investigationId: string) => Promise<void>;
  onEnqueueFailure?: (investigationId: string) => void;
  onStatusChange?: (row: IncidentInvestigation) => void;
}) {
  const {
    prisma,
    auditService,
    aiBaseUrl = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8100',
    aiInternalApiKey = process.env.AI_INTERNAL_API_KEY || '',
    aiModel = process.env.OLLAMA_MODEL || 'qwen3:4b',
    analyzeClient = createDefaultAnalyzeClient({
      baseUrl: aiBaseUrl,
      internalApiKey: aiInternalApiKey,
    }),
    enqueueJob,
    retrieveKnowledge,
    onEnqueueFailure,
    onStatusChange,
  } = deps;

  return {
    async requestInvestigation(
      scope: InvestigationScope,
      incidentId: string,
      actorUserId: string,
      correlationId?: string,
    ) {
      const built = await buildIncidentEvidencePacket(prisma, scope, incidentId);
      if (!built) throw new NotFoundError('Incident not found');

      // Deduplicate active (QUEUED or RUNNING) jobs for identical incident + evidence fingerprint.
      const existing = await prisma.incidentInvestigation.findFirst({
        where: {
          incidentId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          evidenceFingerprint: built.fingerprint,
          status: { in: ['QUEUED', 'RUNNING'] },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (existing) return { investigation: existing, deduplicated: true };

      let deduplicated = false;
      const created = await prisma
        .$transaction(async (tx) => {
          const row = await tx.incidentInvestigation.create({
            data: {
              incidentId,
              workspaceId: scope.workspaceId,
              projectId: scope.projectId,
              environmentId: scope.environmentId,
              requestedByUserId: actorUserId,
              status: 'QUEUED',
              provider: 'ollama',
              modelName: aiModel,
              evidenceContractVersion: built.packet.contractVersion,
              evidenceFingerprint: built.fingerprint,
              evidenceSnapshot: built.packet as unknown as object,
            },
          });
          await auditService.record(tx, {
            workspaceId: scope.workspaceId,
            actorUserId,
            action: 'AI_INVESTIGATION_REQUESTED',
            resourceType: 'INCIDENT_INVESTIGATION',
            resourceId: row.id,
            correlationId,
            metadata: { incidentId, modelName: aiModel },
          });
          return row;
        })
        .catch(async (err: unknown) => {
          if (!isUniqueConstraintError(err)) throw err;
          const active = await prisma.incidentInvestigation.findFirst({
            where: {
              incidentId,
              workspaceId: scope.workspaceId,
              projectId: scope.projectId,
              environmentId: scope.environmentId,
              evidenceFingerprint: built.fingerprint,
              status: { in: ['QUEUED', 'RUNNING'] },
            },
          });
          if (!active) throw err;
          deduplicated = true;
          return active;
        });

      if (!deduplicated) onStatusChange?.(created);
      if (enqueueJob) {
        try {
          await enqueueJob(created.id);
        } catch {
          // The durable QUEUED record is recovered by the bounded queue sweep.
          onEnqueueFailure?.(created.id);
        }
      }

      return { investigation: created, deduplicated };
    },

    async executeInvestigation(investigationId: string, correlationId?: string, canRetry = false) {
      const startedAt = new Date();
      const claimed = await prisma.incidentInvestigation.updateMany({
        where: { id: investigationId, status: 'QUEUED' },
        data: { status: 'RUNNING', startedAt, errorCode: null, errorMessage: null },
      });
      if (!claimed.count)
        return prisma.incidentInvestigation.findUnique({ where: { id: investigationId } });
      const row = await prisma.incidentInvestigation.findUniqueOrThrow({
        where: { id: investigationId },
      });
      const claim = { id: investigationId, status: 'RUNNING' as const, startedAt };
      onStatusChange?.(row);

      let res: FastApiAnalyzeResult;
      try {
        let packet = row.evidenceSnapshot as unknown as Record<string, unknown>;
        if (retrieveKnowledge && !packet.knowledge) {
          let knowledge: InvestigationKnowledge;
          try {
            knowledge = await retrieveKnowledge(row, row.incidentId);
          } catch {
            knowledge = { status: 'UNAVAILABLE', sources: [] };
          }
          packet = { ...packet, knowledge };
          const saved = await prisma.incidentInvestigation.updateMany({
            where: claim,
            data: { evidenceSnapshot: packet as object },
          });
          if (!saved.count)
            return prisma.incidentInvestigation.findUnique({ where: { id: investigationId } });
        }
        res = await analyzeClient(packet, correlationId ?? row.id, {
          workspaceId: row.workspaceId,
          projectId: row.projectId,
          environmentId: row.environmentId,
        });
      } catch (err) {
        const code =
          typeof (err as { code?: unknown }).code === 'string'
            ? (err as { code: string }).code
            : 'PROVIDER_UNAVAILABLE';
        const message = sanitizeEvidenceText(
          err instanceof Error ? err.message : 'Investigation failed',
          480,
        );
        const retry = canRetry && RETRYABLE_CODES.has(code);
        const failed = await prisma.$transaction(async (tx) => {
          const changed = await tx.incidentInvestigation.updateMany({
            where: claim,
            data: {
              status: retry ? 'QUEUED' : 'FAILED',
              durationMs: Date.now() - startedAt.getTime(),
              completedAt: retry ? null : new Date(),
              errorCode: code.slice(0, 64),
              errorMessage: message,
            },
          });
          if (changed.count && !retry) {
            await auditService.record(tx, {
              workspaceId: row.workspaceId,
              actorUserId: row.requestedByUserId,
              action: 'AI_INVESTIGATION_FAILED',
              resourceType: 'INCIDENT_INVESTIGATION',
              resourceId: row.id,
              correlationId,
              metadata: { incidentId: row.incidentId, errorCode: code },
            });
          }
          return tx.incidentInvestigation.findUnique({ where: { id: investigationId } });
        });
        if (failed) onStatusChange?.(failed);
        if (retry) throw err;
        return failed;
      }
      const completed = await prisma.$transaction(async (tx) => {
        const changed = await tx.incidentInvestigation.updateMany({
          where: claim,
          data: {
            status: 'COMPLETED',
            result: res.result as object,
            provider: res.metadata.provider,
            modelName: res.metadata.model,
            promptVersion: res.metadata.promptVersion,
            promptTokens: res.metadata.promptTokens,
            outputTokens: res.metadata.outputTokens,
            retries: res.metadata.retries,
            durationMs: res.metadata.durationMs,
            completedAt: new Date(),
            errorCode: null,
            errorMessage: null,
          },
        });
        if (changed.count) {
          await auditService.record(tx, {
            workspaceId: row.workspaceId,
            actorUserId: row.requestedByUserId,
            action: 'AI_INVESTIGATION_COMPLETED',
            resourceType: 'INCIDENT_INVESTIGATION',
            resourceId: row.id,
            correlationId,
            metadata: {
              incidentId: row.incidentId,
              durationMs: res.metadata.durationMs,
              model: res.metadata.model,
            },
          });
        }
        return tx.incidentInvestigation.findUnique({ where: { id: investigationId } });
      });
      if (completed) onStatusChange?.(completed);
      return completed;
    },

    async recoverInvestigations(options: {
      runningTimeoutMs: number;
      queuedTimeoutMs: number;
      ensureQueued: (id: string) => Promise<void>;
    }) {
      const now = Date.now();
      const stale = await prisma.incidentInvestigation.findMany({
        where: {
          OR: [
            { status: 'RUNNING', updatedAt: { lt: new Date(now - options.runningTimeoutMs) } },
            { status: 'QUEUED', createdAt: { lt: new Date(now - options.queuedTimeoutMs) } },
          ],
        },
        orderBy: { updatedAt: 'asc' },
        take: 25,
      });
      for (const row of stale) {
        const recovered = await prisma.$transaction(async (tx) => {
          const changed = await tx.incidentInvestigation.updateMany({
            where: { id: row.id, status: row.status, updatedAt: row.updatedAt },
            data: {
              status: 'FAILED',
              completedAt: new Date(),
              errorCode: 'STALE_JOB',
              errorMessage: 'Investigation exceeded its recovery window',
            },
          });
          if (changed.count)
            await auditService.record(tx, {
              workspaceId: row.workspaceId,
              actorUserId: row.requestedByUserId,
              action: 'AI_INVESTIGATION_FAILED',
              resourceType: 'INCIDENT_INVESTIGATION',
              resourceId: row.id,
              metadata: { incidentId: row.incidentId, errorCode: 'STALE_JOB' },
            });
          return changed.count
            ? tx.incidentInvestigation.findUnique({ where: { id: row.id } })
            : null;
        });
        if (recovered) onStatusChange?.(recovered);
      }
      const queued = await prisma.incidentInvestigation.findMany({
        where: { status: 'QUEUED', updatedAt: { lt: new Date(now - 15_000) } },
        orderBy: { updatedAt: 'asc' },
        take: 25,
        select: { id: true },
      });
      for (const row of queued) await options.ensureQueued(row.id);
    },

    async listHistory(
      scope: InvestigationScope,
      filters: { status?: IncidentInvestigation['status']; serviceId?: string; limit: number },
      completedOnly: boolean,
    ) {
      const environment = await prisma.environment.findFirst({
        where: {
          id: scope.environmentId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
        },
        select: { id: true },
      });
      if (!environment) throw new NotFoundError('Environment not found');
      if (completedOnly && filters.status && filters.status !== 'COMPLETED') return [];
      const incidentIds = filters.serviceId
        ? await prisma.incident.findMany({
            where: { ...scope, serviceId: filters.serviceId },
            select: { id: true },
          })
        : undefined;
      return prisma.incidentInvestigation.findMany({
        where: {
          ...scope,
          ...(completedOnly
            ? { status: 'COMPLETED' }
            : filters.status
              ? { status: filters.status }
              : {}),
          ...(incidentIds ? { incidentId: { in: incidentIds.map((i) => i.id) } } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: filters.limit,
        select: {
          id: true,
          incidentId: true,
          status: true,
          modelName: true,
          createdAt: true,
          startedAt: true,
          completedAt: true,
          durationMs: true,
          errorCode: true,
          evidenceFingerprint: true,
          evidenceSnapshot: true,
        },
      });
    },

    async currentFingerprint(scope: InvestigationScope, incidentId: string) {
      return (await buildIncidentEvidencePacket(prisma, scope, incidentId))?.fingerprint ?? null;
    },

    async requesterName(userId: string) {
      return (
        (await prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } }))
          ?.fullName ?? null
      );
    },

    async listInvestigations(scope: InvestigationScope, incidentId: string, completedOnly = false) {
      const incident = await prisma.incident.findFirst({
        where: {
          id: incidentId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
        },
        select: { id: true },
      });
      if (!incident) throw new NotFoundError('Incident not found');

      return prisma.incidentInvestigation.findMany({
        where: {
          incidentId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          ...(completedOnly ? { status: 'COMPLETED' } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
      });
    },

    async getInvestigationById(
      scope: InvestigationScope,
      incidentId: string,
      investigationId: string,
      completedOnly = false,
    ) {
      const row = await prisma.incidentInvestigation.findFirst({
        where: {
          id: investigationId,
          incidentId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          ...(completedOnly ? { status: 'COMPLETED' } : {}),
        },
      });
      if (!row) throw new NotFoundError('Investigation not found');
      return row;
    },
  };
}

export type InvestigationService = ReturnType<typeof createInvestigationService>;
