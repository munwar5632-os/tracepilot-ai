import type { PrismaClient } from '../../generated/prisma/client.js';
import { NotFoundError } from '../../lib/errors.js';
import { sanitizeMetadata } from '../../lib/log-sanitizer.js';
import type { AuditService } from '../audit/audit.service.js';
import type { HealthCheckRepository } from '../health-checks/health-check.repository.js';
import type { IncidentService } from '../incidents/incident.service.js';
import { sanitizeEvidenceText } from '../investigations/evidence-builder.js';
import type { InvestigationService } from '../investigations/investigation.service.js';
import type { KnowledgeService } from '../knowledge/knowledge.service.js';
import { sanitizeKnowledgeText } from '../knowledge/knowledge.text.js';
import type { LogRepository } from '../logs/log.repository.js';
import type { MetricsRepository } from '../metrics/metrics.repository.js';
import type { ServiceRepository } from '../services/service.repository.js';
import type { McpScopeHeaders } from './mcp.validation.js';

export type McpToolName =
  | 'list_services'
  | 'get_service_health_history'
  | 'search_logs'
  | 'get_metrics'
  | 'get_incident_details'
  | 'list_previous_investigations'
  | 'search_knowledge_base';

const DEFAULT_LOOKBACK_MS = 60 * 60 * 1000;
const MAX_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

function resolveTimeWindow(from?: Date, to?: Date): { from: Date; to: Date } {
  const end = to ?? new Date();
  const rawStart = from ?? new Date(end.getTime() - DEFAULT_LOOKBACK_MS);
  const clampedStart =
    end.getTime() - rawStart.getTime() > MAX_LOOKBACK_MS
      ? new Date(end.getTime() - MAX_LOOKBACK_MS)
      : rawStart;
  return clampedStart <= end ? { from: clampedStart, to: end } : { from: end, to: end };
}

function safeText(value: string | null | undefined, maxLen = 400): string | null {
  if (value === null || value === undefined) return null;
  return sanitizeEvidenceText(value, maxLen);
}

function safeRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return sanitizeMetadata(value as Record<string, unknown>) ?? null;
}

export function createMcpService(deps: {
  prisma: PrismaClient;
  auditService: AuditService;
  serviceRepository: ServiceRepository;
  healthCheckRepository: HealthCheckRepository;
  logRepository: LogRepository;
  metricsRepository: MetricsRepository;
  incidentService: IncidentService;
  investigationService: InvestigationService;
  knowledgeService: KnowledgeService;
  knowledgeMinSimilarity: number;
}) {
  const {
    prisma,
    auditService,
    serviceRepository,
    healthCheckRepository,
    logRepository,
    metricsRepository,
    incidentService,
    investigationService,
    knowledgeService,
    knowledgeMinSimilarity,
  } = deps;

  async function verifyScope(scope: McpScopeHeaders): Promise<void> {
    const envRow = await prisma.environment.findFirst({
      where: {
        id: scope.environmentId,
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        project: { archivedAt: null },
        workspace: { archivedAt: null },
      },
      select: { id: true },
    });
    if (!envRow) {
      throw new NotFoundError('Authorized MCP scope not found');
    }
  }

  async function recordAudit(
    scope: McpScopeHeaders,
    toolName: McpToolName,
    correlationId: string | undefined,
    status: 'OK' | 'DENIED' | 'ERROR',
    durationMs: number,
    resultCount: number,
    errorCode?: string,
  ): Promise<void> {
    try {
      await auditService.record(prisma, {
        workspaceId: scope.workspaceId,
        action: status === 'DENIED' ? 'MCP_TOOL_DENIED' : 'MCP_TOOL_EXECUTED',
        resourceType: 'MCP_TOOL',
        resourceId: toolName,
        correlationId,
        metadata: {
          toolName,
          status,
          durationMs,
          resultCount,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          ...(errorCode ? { errorCode } : {}),
        },
      });
    } catch {
      // Audit logging must not leak credentials or crash read-only response handling.
    }
  }

  async function executeTool<T>(
    scope: McpScopeHeaders,
    toolName: McpToolName,
    correlationId: string | undefined,
    fn: () => Promise<{ data: T; resultCount: number }>,
  ): Promise<T> {
    const startedAt = Date.now();
    try {
      await verifyScope(scope);
      const { data, resultCount } = await fn();
      await recordAudit(scope, toolName, correlationId, 'OK', Date.now() - startedAt, resultCount);
      return data;
    } catch (err) {
      const isDenied = err instanceof NotFoundError;
      const code = isDenied ? 'SCOPE_OR_RESOURCE_NOT_FOUND' : 'MCP_TOOL_FAILED';
      await recordAudit(
        scope,
        toolName,
        correlationId,
        isDenied ? 'DENIED' : 'ERROR',
        Date.now() - startedAt,
        0,
        code,
      );
      throw err;
    }
  }

  return {
    async listServices(
      scope: McpScopeHeaders,
      input: { limit: number; status?: string; search?: string },
      correlationId?: string,
    ) {
      return executeTool(scope, 'list_services', correlationId, async () => {
        const rows = await serviceRepository.listByEnvironment(prisma, {
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          limit: input.limit,
          status: input.status as
            'UNKNOWN' | 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'PAUSED' | undefined,
          search: input.search,
        });
        const items = rows.slice(0, input.limit).map((s) => ({
          id: s.id,
          name: safeText(s.name, 120),
          slug: s.slug,
          serviceType: s.serviceType,
          currentStatus: s.currentStatus,
          isEnabled: s.isEnabled,
          checkIntervalSeconds: s.checkIntervalSeconds,
          lastCheckedAt: s.lastCheckedAt?.toISOString() ?? null,
          lastSuccessfulAt: s.lastSuccessfulAt?.toISOString() ?? null,
          lastFailedAt: s.lastFailedAt?.toISOString() ?? null,
        }));
        return { data: { services: items, count: items.length }, resultCount: items.length };
      });
    },

    async getServiceHealthHistory(
      scope: McpScopeHeaders,
      input: {
        serviceId: string;
        from?: Date;
        to?: Date;
        outcome?: 'SUCCESS' | 'FAILURE';
        limit: number;
      },
      correlationId?: string,
    ) {
      return executeTool(scope, 'get_service_health_history', correlationId, async () => {
        const svc = await serviceRepository.findActiveById(prisma, {
          serviceId: input.serviceId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
        });
        if (!svc) throw new NotFoundError('Service not found');
        const window = resolveTimeWindow(input.from, input.to);
        const rows = await healthCheckRepository.listByService(prisma, {
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          serviceId: input.serviceId,
          from: window.from,
          to: window.to,
          outcome: input.outcome,
          limit: input.limit,
        });
        const checks = rows.slice(0, input.limit).map((hc) => ({
          id: hc.id,
          outcome: hc.outcome,
          httpStatusCode: hc.httpStatusCode,
          latencyMs: hc.latencyMs,
          failureCategory: hc.failureCategory,
          safeErrorMessage: safeText(hc.safeErrorMessage, 240),
          triggerType: hc.triggerType,
          startedAt: hc.startedAt.toISOString(),
          completedAt: hc.completedAt.toISOString(),
        }));
        return {
          data: {
            serviceId: svc.id,
            serviceName: safeText(svc.name, 120),
            windowStart: window.from.toISOString(),
            windowEnd: window.to.toISOString(),
            checks,
            count: checks.length,
          },
          resultCount: checks.length,
        };
      });
    },

    async searchLogs(
      scope: McpScopeHeaders,
      input: {
        serviceId?: string;
        levels?: ('TRACE' | 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL')[];
        search?: string;
        requestId?: string;
        from?: Date;
        to?: Date;
        limit: number;
      },
      correlationId?: string,
    ) {
      return executeTool(scope, 'search_logs', correlationId, async () => {
        const window = resolveTimeWindow(input.from, input.to);
        const rows = await logRepository.listLogs(
          {
            workspaceId: scope.workspaceId,
            projectId: scope.projectId,
            environmentId: scope.environmentId,
            serviceId: input.serviceId,
            levels: input.levels,
            search: input.search,
            requestId: input.requestId,
            from: window.from,
            to: window.to,
          },
          null,
          input.limit,
        );
        const logs = rows.items.slice(0, input.limit).map((row) => ({
          id: row.id,
          serviceId: row.serviceId,
          level: row.level,
          message: safeText(row.message, 400),
          source: safeText(row.source, 80),
          httpStatusCode: row.httpStatusCode,
          requestId: safeText(row.requestId, 128),
          traceId: safeText(row.traceId, 128),
          timestamp: row.timestamp.toISOString(),
          metadata: safeRecord(row.metadata),
        }));
        return {
          data: {
            windowStart: window.from.toISOString(),
            windowEnd: window.to.toISOString(),
            logs,
            count: logs.length,
          },
          resultCount: logs.length,
        };
      });
    },

    async getMetrics(
      scope: McpScopeHeaders,
      input: {
        serviceId?: string;
        instanceId?: string;
        from?: Date;
        to?: Date;
        limit: number;
      },
      correlationId?: string,
    ) {
      return executeTool(scope, 'get_metrics', correlationId, async () => {
        const window = resolveTimeWindow(input.from, input.to);
        const rows = await metricsRepository.findIntervals({
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          serviceId: input.serviceId,
          instanceId: input.instanceId,
          from: window.from,
          to: window.to,
        });
        const bounded = rows.slice(-input.limit).map((r) => ({
          serviceId: r.serviceId,
          instanceId: safeText(r.instanceId, 80),
          intervalStart: r.intervalStart.toISOString(),
          intervalEnd: r.intervalEnd.toISOString(),
          totalRequests: r.totalRequests,
          error4xxCount: r.status4xx,
          error5xxCount: r.status5xx,
          durationSumMs: r.durationSumMs,
          cpuPercent: r.cpuPercent,
          memoryRssBytes: r.memoryRssBytes === null ? null : Number(r.memoryRssBytes),
        }));
        return {
          data: {
            windowStart: window.from.toISOString(),
            windowEnd: window.to.toISOString(),
            intervals: bounded,
            count: bounded.length,
          },
          resultCount: bounded.length,
        };
      });
    },

    async getIncidentDetails(
      scope: McpScopeHeaders,
      input: { incidentId: string },
      correlationId?: string,
    ) {
      return executeTool(scope, 'get_incident_details', correlationId, async () => {
        const details = await incidentService.getIncidentById(scope, input.incidentId);
        const timelineItems = details.timelineEvents.slice(-20).map((t) => ({
          id: t.id,
          eventType: t.eventType,
          actorType: t.actorType,
          comment: safeText(t.comment, 300),
          createdAt: t.createdAt.toISOString(),
          metadata: safeRecord(t.metadata),
        }));
        return {
          data: {
            incident: {
              id: details.id,
              title: safeText(details.title, 180),
              description: safeText(details.description, 400),
              status: details.status,
              severity: details.severity,
              source: details.source,
              serviceId: details.serviceId,
              serviceName: safeText(details.serviceName, 120),
              ruleType: details.ruleType,
              triggerValue: details.triggerValue,
              thresholdValue: details.thresholdValue,
              openedAt: details.openedAt.toISOString(),
              resolvedAt: details.resolvedAt?.toISOString() ?? null,
            },
            timeline: timelineItems,
          },
          resultCount: 1 + timelineItems.length,
        };
      });
    },

    async listPreviousInvestigations(
      scope: McpScopeHeaders,
      input: { incidentId: string; limit: number },
      correlationId?: string,
    ) {
      return executeTool(scope, 'list_previous_investigations', correlationId, async () => {
        // Completed-only keeps unverified/in-flight outputs out of MCP context.
        const rows = await investigationService.listInvestigations(scope, input.incidentId, true);
        const items = rows.slice(0, input.limit).map((inv) => {
          const resultObj =
            inv.result && typeof inv.result === 'object'
              ? (inv.result as { summary?: unknown; insufficient_evidence?: unknown })
              : null;
          return {
            id: inv.id,
            status: inv.status,
            modelName: inv.modelName,
            durationMs: inv.durationMs,
            completedAt: inv.completedAt?.toISOString() ?? null,
            summary:
              typeof resultObj?.summary === 'string' ? safeText(resultObj.summary, 300) : null,
            insufficientEvidence: Boolean(resultObj?.insufficient_evidence),
          };
        });
        return {
          data: { investigations: items, count: items.length },
          resultCount: items.length,
        };
      });
    },

    async searchKnowledgeBase(
      scope: McpScopeHeaders,
      input: {
        query: string;
        serviceId?: string;
        mode: 'hybrid' | 'semantic' | 'keyword';
        limit: number;
      },
      correlationId?: string,
    ) {
      return executeTool(scope, 'search_knowledge_base', correlationId, async () => {
        const result = await knowledgeService.search(
          scope.workspaceId,
          {
            query: input.query,
            projectId: scope.projectId,
            serviceId: input.serviceId,
            mode: input.mode,
            limit: input.limit,
          },
          45_000,
        );
        const items = result.items
          .filter(
            (match) =>
              input.mode === 'keyword' ||
              (match.semanticSimilarity !== null &&
                match.semanticSimilarity >= knowledgeMinSimilarity),
          )
          .slice(0, input.limit)
          .map((match) => ({
            documentId: match.documentId,
            versionId: match.versionId,
            chunkId: match.chunkId,
            title: sanitizeKnowledgeText(match.title, 180).slice(0, 180),
            heading: match.heading ? sanitizeKnowledgeText(match.heading, 120).slice(0, 120) : null,
            text: sanitizeKnowledgeText(match.text, 500).slice(0, 500),
            score: match.score,
            semanticSimilarity: match.semanticSimilarity,
          }));
        return {
          data: {
            mode: input.mode,
            items,
            count: items.length,
          },
          resultCount: items.length,
        };
      });
    },
  };
}

export type McpService = ReturnType<typeof createMcpService>;
