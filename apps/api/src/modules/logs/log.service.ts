import type { LogLevel, Prisma } from '../../generated/prisma/client.js';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../lib/errors.js';
import {
  generateIngestionCredential,
  parseIngestionCredential,
  verifyIngestionKeyHash,
} from '../../lib/ingestion-credential.js';
import {
  sanitizeMessage,
  sanitizeMetadata,
  sanitizeStackTrace,
  sanitizeText,
} from '../../lib/log-sanitizer.js';
import type { PrismaClient } from '../../lib/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import {
  createLogRealtimeEvent,
  type LogEventPublisher,
} from '../../realtime/log-event.publisher.js';
import type { LogFilterParams, LogRepository } from './log.repository.js';
import {
  decodeLogCursor,
  encodeLogCursor,
  resolveLogTimeWindow,
  type ListLogsQueryInput,
  type LogSummaryQueryInput,
  type SingleLogEventInput,
} from './log.validation.js';

export interface AuthenticatedCredential {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  serviceName: string;
  keyId: string;
  scopes: string[];
}

export interface LogServiceDeps {
  prisma: PrismaClient;
  logRepository: LogRepository;
  auditService: AuditService;
  eventPublisher?: LogEventPublisher;
  retentionDays?: number;
  cleanupBatchSize?: number;
}

function serializeLogRow(row: {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  eventId: string | null;
  timestamp: Date;
  ingestedAt: Date;
  level: LogLevel;
  message: string;
  source: string | null;
  requestId: string | null;
  traceId: string | null;
  spanId: string | null;
  httpMethod: string | null;
  httpRoute: string | null;
  httpStatusCode: number | null;
  durationMs: number | null;
  errorType: string | null;
  stackTrace: string | null;
  metadata: unknown;
  service: { id: string; name: string; slug: string; archivedAt: Date | null };
}) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    environmentId: row.environmentId,
    serviceId: row.serviceId,
    serviceName: row.service.name,
    serviceSlug: row.service.slug,
    eventId: row.eventId,
    timestamp: row.timestamp.toISOString(),
    ingestedAt: row.ingestedAt.toISOString(),
    level: row.level,
    message: row.message,
    source: row.source,
    requestId: row.requestId,
    traceId: row.traceId,
    spanId: row.spanId,
    httpMethod: row.httpMethod,
    httpRoute: row.httpRoute,
    httpStatusCode: row.httpStatusCode,
    durationMs: row.durationMs,
    errorType: row.errorType,
    stackTrace: row.stackTrace,
    metadata:
      row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : null,
  };
}

function toFilterParams(
  scope: { workspaceId: string; projectId: string; environmentId: string },
  query: Omit<ListLogsQueryInput, 'cursor' | 'limit'>,
): { filters: LogFilterParams; from: Date; to: Date; bucketSeconds: number } {
  const { from, to, bucketSeconds } = resolveLogTimeWindow(query.range, query.from, query.to);
  return {
    filters: {
      workspaceId: scope.workspaceId,
      projectId: scope.projectId,
      environmentId: scope.environmentId,
      from,
      to,
      serviceId: query.serviceId,
      levels: query.levels as LogLevel[] | undefined,
      search: query.search,
      source: query.source,
      requestId: query.requestId,
      traceId: query.traceId,
      httpStatusCode: query.httpStatusCode,
    },
    from,
    to,
    bucketSeconds,
  };
}

export function createLogService(deps: LogServiceDeps) {
  const { prisma, logRepository, auditService, eventPublisher } = deps;

  async function ensureActiveService(scope: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    serviceId: string;
  }) {
    const svc = await prisma.monitoredService.findFirst({
      where: {
        id: scope.serviceId,
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        environmentId: scope.environmentId,
        archivedAt: null,
        project: { archivedAt: null },
        workspace: { archivedAt: null },
      },
      select: { id: true, name: true },
    });
    if (!svc) {
      throw new NotFoundError('Monitored service not found');
    }
    return svc;
  }

  async function ensureActiveEnvironment(scope: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
  }) {
    const env = await prisma.environment.findFirst({
      where: {
        id: scope.environmentId,
        projectId: scope.projectId,
        workspaceId: scope.workspaceId,
        project: { archivedAt: null },
        workspace: { archivedAt: null },
      },
      select: { id: true },
    });
    if (!env) {
      throw new NotFoundError('Environment not found');
    }
  }

  return {
    async authenticateCredential(
      rawHeaderKey: string | undefined,
      requiredScope: 'logs:write' | 'metrics:write' = 'logs:write',
    ): Promise<AuthenticatedCredential> {
      const parsed = parseIngestionCredential(rawHeaderKey);
      if (!parsed) {
        throw new UnauthorizedError('Invalid ingestion credential');
      }
      const record = await logRepository.findActiveCredentialByKeyId(parsed.keyId);
      if (!record || record.revokedAt !== null || record.service.archivedAt !== null) {
        throw new UnauthorizedError('Invalid or revoked ingestion credential');
      }
      if (!verifyIngestionKeyHash(parsed.rawKey, record.keyHash)) {
        throw new UnauthorizedError('Invalid ingestion credential');
      }
      if (!record.scopes.includes(requiredScope)) {
        throw new ForbiddenError(`Credential does not have required scope: ${requiredScope}`);
      }
      return {
        id: record.id,
        workspaceId: record.workspaceId,
        projectId: record.projectId,
        environmentId: record.environmentId,
        serviceId: record.serviceId,
        serviceName: record.service.name,
        keyId: record.keyId,
        scopes: record.scopes,
      };
    },

    async ingestLogs(credential: AuthenticatedCredential, events: SingleLogEventInput[]) {
      const rows = events.map((ev) => ({
        workspaceId: credential.workspaceId,
        projectId: credential.projectId,
        environmentId: credential.environmentId,
        serviceId: credential.serviceId,
        eventId: ev.eventId,
        timestamp: new Date(ev.timestamp),
        level: ev.level as LogLevel,
        message: sanitizeMessage(ev.message),
        source: ev.source ? sanitizeText(ev.source, 120) : null,
        requestId: ev.requestId ? sanitizeText(ev.requestId, 128) : null,
        traceId: ev.traceId ? sanitizeText(ev.traceId, 128) : null,
        spanId: ev.spanId ? sanitizeText(ev.spanId, 128) : null,
        httpMethod: ev.httpMethod,
        httpRoute: ev.httpRoute ? sanitizeText(ev.httpRoute, 512) : null,
        httpStatusCode: ev.httpStatusCode ?? null,
        durationMs: ev.durationMs ?? null,
        errorType: ev.errorType ? sanitizeText(ev.errorType, 120) : null,
        stackTrace: sanitizeStackTrace(ev.stackTrace),
        metadata: sanitizeMetadata(ev.metadata ?? null) as Prisma.InputJsonValue | null,
      }));

      const { inserted, duplicates } = await logRepository.insertLogsIdempotent(rows);
      await logRepository.touchCredentialLastUsed(credential.id).catch(() => undefined);

      // Publish ONLY after durable PostgreSQL persistence.
      if (eventPublisher && inserted.length > 0) {
        const realtimeEvents = inserted.map((r) =>
          createLogRealtimeEvent(r, credential.serviceName),
        );
        await eventPublisher.publishIngested(realtimeEvents);
      }

      return {
        accepted: inserted.length,
        duplicates,
        total: events.length,
      };
    },

    async listCredentials(scope: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
    }) {
      await ensureActiveService(scope);
      return logRepository.listCredentials(scope);
    },

    async createCredential(
      scope: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
      },
      actorUserId: string,
      name: string,
      correlationId?: string,
      scopes: string[] = ['logs:write'],
    ) {
      const svc = await ensureActiveService(scope);
      const generated = generateIngestionCredential();
      const credential = await logRepository.createCredential({
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        environmentId: scope.environmentId,
        serviceId: scope.serviceId,
        name: name.trim(),
        keyId: generated.keyId,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        scopes,
        createdById: actorUserId,
      });

      await auditService.record(prisma, {
        workspaceId: scope.workspaceId,
        actorUserId,
        action: 'INGESTION_CREDENTIAL_CREATED',
        resourceType: 'INGESTION_CREDENTIAL',
        resourceId: credential.id,
        correlationId,
        metadata: {
          serviceId: scope.serviceId,
          serviceName: svc.name,
          keyId: credential.keyId,
          credentialName: credential.name,
        },
      });

      return {
        credential,
        /** Displayed ONCE to the creating administrator; never stored or logged. */
        secret: generated.rawKey,
      };
    },

    async rotateCredential(
      scope: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
        credentialId: string;
      },
      actorUserId: string,
      correlationId?: string,
    ) {
      const svc = await ensureActiveService(scope);
      const existing = await logRepository.findCredentialById(scope);
      if (!existing || existing.revokedAt !== null) {
        throw new NotFoundError('Active ingestion credential not found');
      }
      const generated = generateIngestionCredential();
      const { revoked, created } = await logRepository.rotateCredential(existing.id, actorUserId, {
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        environmentId: scope.environmentId,
        serviceId: scope.serviceId,
        name: existing.name,
        keyId: generated.keyId,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        scopes: existing.scopes,
        createdById: actorUserId,
      });

      await auditService.record(prisma, {
        workspaceId: scope.workspaceId,
        actorUserId,
        action: 'INGESTION_CREDENTIAL_ROTATED',
        resourceType: 'INGESTION_CREDENTIAL',
        resourceId: created.id,
        correlationId,
        metadata: {
          serviceId: scope.serviceId,
          serviceName: svc.name,
          previousKeyId: revoked.keyId,
          newKeyId: created.keyId,
        },
      });

      return {
        revokedCredential: revoked,
        credential: created,
        secret: generated.rawKey,
      };
    },

    async revokeCredential(
      scope: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
        credentialId: string;
      },
      actorUserId: string,
      correlationId?: string,
    ) {
      const svc = await ensureActiveService(scope);
      const existing = await logRepository.findCredentialById(scope);
      if (!existing) {
        throw new NotFoundError('Ingestion credential not found');
      }
      if (existing.revokedAt !== null) {
        return existing;
      }
      const revoked = await logRepository.revokeCredential(existing.id, actorUserId);

      await auditService.record(prisma, {
        workspaceId: scope.workspaceId,
        actorUserId,
        action: 'INGESTION_CREDENTIAL_REVOKED',
        resourceType: 'INGESTION_CREDENTIAL',
        resourceId: revoked.id,
        correlationId,
        metadata: {
          serviceId: scope.serviceId,
          serviceName: svc.name,
          keyId: revoked.keyId,
        },
      });

      return revoked;
    },

    async listLogs(
      scope: { workspaceId: string; projectId: string; environmentId: string },
      query: ListLogsQueryInput,
    ) {
      await ensureActiveEnvironment(scope);
      const { filters, from, to } = toFilterParams(scope, query);
      const cursor = decodeLogCursor(query.cursor);
      const { items, hasMore } = await logRepository.listLogs(filters, cursor, query.limit);
      const last = items[items.length - 1];
      const nextCursor =
        hasMore && last
          ? encodeLogCursor({ timestamp: last.timestamp.toISOString(), id: last.id })
          : null;

      return {
        items: items.map(serializeLogRow),
        nextCursor,
        hasMore,
        window: { from: from.toISOString(), to: to.toISOString() },
      };
    },

    async getLogById(scope: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      logId: string;
    }) {
      await ensureActiveEnvironment(scope);
      const row = await logRepository.findLogById(scope);
      if (!row) {
        throw new NotFoundError('Log entry not found');
      }
      return serializeLogRow(row);
    },

    async getSummaryAndVolume(
      scope: { workspaceId: string; projectId: string; environmentId: string },
      query: LogSummaryQueryInput,
    ) {
      await ensureActiveEnvironment(scope);
      const { filters, from, to, bucketSeconds } = toFilterParams(scope, query);
      const [counts, series] = await Promise.all([
        logRepository.getSeveritySummary(filters),
        logRepository.getVolumeTimeSeries(filters, bucketSeconds),
      ]);
      return {
        counts,
        series,
        window: { from: from.toISOString(), to: to.toISOString(), bucketSeconds },
      };
    },

    async runRetentionCleanup(now = new Date()) {
      const retentionDays = deps.retentionDays ?? 7;
      const batchSize = deps.cleanupBatchSize ?? 500;
      const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
      let deletedCount = 0;
      let batches = 0;
      for (let i = 0; i < 20; i++) {
        const deleted = await logRepository.deleteExpiredLogsBatch(cutoff, batchSize);
        batches += 1;
        deletedCount += deleted;
        if (deleted < batchSize) break;
      }
      return { deletedCount, batches, cutoffIso: cutoff.toISOString(), retentionDays };
    },
  };
}

export type LogService = ReturnType<typeof createLogService>;
