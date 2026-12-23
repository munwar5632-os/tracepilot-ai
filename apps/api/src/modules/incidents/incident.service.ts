import type {
  IncidentActorType,
  IncidentRuleType,
  IncidentSeverity,
  IncidentStatus,
  IncidentTimelineEventType,
} from '../../generated/prisma/client.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import type { PrismaClient } from '../../lib/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { aggregateMetricIntervals } from '../metrics/metrics-math.js';
import {
  DEFAULT_INCIDENT_RULES,
  evaluateRuleWindow,
  INCIDENT_RULE_TYPES,
  type EffectiveIncidentRule,
  type IncidentRuleTypeValue,
} from './incident-rules.js';
import { canTransitionIncidentStatus, type IncidentStatusValue } from './incident-state-machine.js';

export interface IncidentScope {
  workspaceId: string;
  projectId: string;
  environmentId: string;
}

export interface IncidentNotificationEvent {
  type: 'INCIDENT_CREATED' | 'INCIDENT_SEVERITY_CHANGED' | 'INCIDENT_RESOLVED';
  workspaceId: string;
  projectId: string;
  environmentId: string;
  incidentId: string;
  severity: IncidentSeverity;
  title: string;
  message: string;
  dedupeKey: string;
  correlationId?: string;
}

export interface IncidentServiceDeps {
  prisma: PrismaClient;
  auditService: AuditService;
  onIncidentEvent?: (event: IncidentNotificationEvent) => void;
}

export function createIncidentService(deps: IncidentServiceDeps) {
  const { prisma, auditService, onIncidentEvent } = deps;

  async function ensureActiveEnvironment(scope: IncidentScope) {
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
    if (!env) throw new NotFoundError('Environment not found');
  }

  async function resolveEffectiveRules(
    scope: IncidentScope,
    serviceId?: string,
  ): Promise<EffectiveIncidentRule[]> {
    const rows = await prisma.incidentRule.findMany({
      where: {
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        environmentId: scope.environmentId,
        OR: [{ serviceId: null }, ...(serviceId ? [{ serviceId }] : [])],
      },
    });

    const envMap = new Map<IncidentRuleTypeValue, (typeof rows)[number]>();
    const svcMap = new Map<IncidentRuleTypeValue, (typeof rows)[number]>();
    for (const r of rows) {
      if (r.serviceId === null) envMap.set(r.ruleType as IncidentRuleTypeValue, r);
      else if (serviceId && r.serviceId === serviceId) {
        svcMap.set(r.ruleType as IncidentRuleTypeValue, r);
      }
    }

    return INCIDENT_RULE_TYPES.map((ruleType) => {
      const base = DEFAULT_INCIDENT_RULES[ruleType];
      const override = svcMap.get(ruleType);
      const envRow = envMap.get(ruleType);
      const chosen = override ?? envRow;
      if (!chosen) {
        return { ...base, source: 'DEFAULT' as const };
      }
      return {
        ...base,
        isEnabled: chosen.isEnabled,
        severity: chosen.severity,
        thresholdValue: chosen.thresholdValue,
        evaluationWindowSeconds: chosen.evaluationWindowSeconds,
        minSampleSize: chosen.minSampleSize,
        consecutiveTriggerWindows: chosen.consecutiveTriggerWindows,
        consecutiveRecoveryWindows: chosen.consecutiveRecoveryWindows,
        cooldownSeconds: chosen.cooldownSeconds,
        source: override ? ('SERVICE_OVERRIDE' as const) : ('ENVIRONMENT' as const),
      };
    });
  }

  async function transitionIncident(
    scope: IncidentScope,
    incidentId: string,
    targetStatus: IncidentStatusValue,
    options: {
      actorType: IncidentActorType;
      actorUserId?: string;
      eventType: IncidentTimelineEventType;
      summary: string;
      comment?: string | null;
      expectedVersion?: number;
      correlationId?: string;
    },
  ) {
    return prisma.$transaction(async (tx) => {
      const current = await tx.incident.findFirst({
        where: {
          id: incidentId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
        },
      });
      if (!current) throw new NotFoundError('Incident not found');

      if (options.expectedVersion !== undefined && current.version !== options.expectedVersion) {
        throw new ConflictError(
          'Incident was modified concurrently; refresh and try again',
          'INCIDENT_VERSION_CONFLICT',
        );
      }

      if (!canTransitionIncidentStatus(current.status as IncidentStatusValue, targetStatus)) {
        throw new ConflictError(
          `Cannot transition incident from ${current.status} to ${targetStatus}`,
          'INVALID_STATE_TRANSITION',
        );
      }

      const now = new Date();
      const updated = await tx.incident.update({
        where: { id: current.id },
        data: {
          status: targetStatus as IncidentStatus,
          version: { increment: 1 },
          ...(targetStatus === 'ACKNOWLEDGED'
            ? { acknowledgedAt: current.acknowledgedAt ?? now }
            : {}),
          ...(targetStatus === 'INVESTIGATING'
            ? { investigatingAt: current.investigatingAt ?? now }
            : {}),
          ...(targetStatus === 'RESOLVED'
            ? {
                resolvedAt: now,
                ...(options.comment ? { resolutionSummary: options.comment.slice(0, 500) } : {}),
              }
            : {}),
          ...(targetStatus === 'OPEN' && current.status === 'RESOLVED'
            ? { reopenedAt: now, resolvedAt: null }
            : {}),
        },
      });

      await tx.incidentTimelineEvent.create({
        data: {
          incidentId: current.id,
          workspaceId: scope.workspaceId,
          actorType: options.actorType,
          actorUserId: options.actorUserId ?? null,
          eventType: options.eventType,
          summary: options.summary,
          fromStatus: current.status,
          toStatus: targetStatus as IncidentStatus,
          comment: options.comment ?? null,
        },
      });

      await auditService.record(tx, {
        workspaceId: scope.workspaceId,
        actorUserId: options.actorUserId ?? null,
        action: 'INCIDENT_STATUS_CHANGED',
        resourceType: 'INCIDENT',
        resourceId: current.id,
        correlationId: options.correlationId,
        metadata: {
          actorType: options.actorType,
          fromStatus: current.status,
          toStatus: targetStatus,
          eventType: options.eventType,
        },
      });

      return updated;
    });
  }

  return {
    resolveEffectiveRules,

    async listIncidents(
      scope: IncidentScope,
      filters: {
        status?: IncidentStatus;
        severity?: IncidentSeverity;
        serviceId?: string;
        ruleType?: IncidentRuleType;
        limit: number;
      },
    ) {
      await ensureActiveEnvironment(scope);
      const [items, counts] = await Promise.all([
        prisma.incident.findMany({
          where: {
            workspaceId: scope.workspaceId,
            projectId: scope.projectId,
            environmentId: scope.environmentId,
            ...(filters.status ? { status: filters.status } : {}),
            ...(filters.severity ? { severity: filters.severity } : {}),
            ...(filters.serviceId ? { serviceId: filters.serviceId } : {}),
            ...(filters.ruleType ? { ruleType: filters.ruleType } : {}),
          },
          orderBy: [{ openedAt: 'desc' }],
          take: filters.limit,
        }),
        prisma.incident.groupBy({
          by: ['status'],
          where: {
            workspaceId: scope.workspaceId,
            projectId: scope.projectId,
            environmentId: scope.environmentId,
          },
          _count: { _all: true },
        }),
      ]);

      const serviceIds = Array.from(new Set(items.map((i) => i.serviceId)));
      const services = serviceIds.length
        ? await prisma.monitoredService.findMany({
            where: { id: { in: serviceIds } },
            select: { id: true, name: true, slug: true },
          })
        : [];
      const svcMap = new Map(services.map((s) => [s.id, s]));

      const summary = { OPEN: 0, ACKNOWLEDGED: 0, INVESTIGATING: 0, RESOLVED: 0 };
      for (const c of counts) summary[c.status] = c._count._all;

      return {
        items: items.map((i) => ({
          ...i,
          serviceName: svcMap.get(i.serviceId)?.name ?? 'Unknown service',
        })),
        summary,
      };
    },

    async getIncidentById(scope: IncidentScope, incidentId: string) {
      await ensureActiveEnvironment(scope);
      const incident = await prisma.incident.findFirst({
        where: {
          id: incidentId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
        },
        include: {
          timelineEvents: { orderBy: [{ createdAt: 'asc' }] },
        },
      });
      if (!incident) throw new NotFoundError('Incident not found');

      const svc = await prisma.monitoredService.findFirst({
        where: { id: incident.serviceId },
        select: { id: true, name: true, slug: true, currentStatus: true },
      });

      return {
        ...incident,
        serviceName: svc?.name ?? 'Unknown service',
        serviceStatus: svc?.currentStatus ?? 'UNKNOWN',
      };
    },

    async createManualIncident(
      scope: IncidentScope,
      actorUserId: string,
      input: {
        serviceId: string;
        title: string;
        description?: string | null;
        severity: IncidentSeverity;
      },
      correlationId?: string,
    ) {
      await ensureActiveEnvironment(scope);
      const svc = await prisma.monitoredService.findFirst({
        where: {
          id: input.serviceId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          archivedAt: null,
        },
        select: { id: true, name: true },
      });
      if (!svc) throw new NotFoundError('Monitored service not found');

      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.incident.create({
          data: {
            workspaceId: scope.workspaceId,
            projectId: scope.projectId,
            environmentId: scope.environmentId,
            serviceId: svc.id,
            title: input.title,
            description: input.description ?? null,
            severity: input.severity,
            status: 'OPEN',
            source: 'USER',
            createdByUserId: actorUserId,
          },
        });

        await tx.incidentTimelineEvent.create({
          data: {
            incidentId: row.id,
            workspaceId: scope.workspaceId,
            actorType: 'USER',
            actorUserId,
            eventType: 'CREATED_MANUAL',
            summary: `Incident opened manually for ${svc.name}`,
            toStatus: 'OPEN',
            comment: input.description ?? null,
          },
        });

        await auditService.record(tx, {
          workspaceId: scope.workspaceId,
          actorUserId,
          action: 'INCIDENT_CREATED',
          resourceType: 'INCIDENT',
          resourceId: row.id,
          correlationId,
          metadata: { source: 'USER', severity: input.severity, serviceId: svc.id },
        });

        return row;
      });
      onIncidentEvent?.({
        type: 'INCIDENT_CREATED',
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        environmentId: scope.environmentId,
        incidentId: created.id,
        severity: created.severity,
        title: created.title,
        message: `Incident opened for ${svc.name} (${created.severity}).`,
        dedupeKey: `incident:${created.id}:created`,
        correlationId,
      });
      return created;
    },

    async acknowledge(
      scope: IncidentScope,
      incidentId: string,
      actorUserId: string,
      expectedVersion?: number,
      comment?: string | null,
      correlationId?: string,
    ) {
      return transitionIncident(scope, incidentId, 'ACKNOWLEDGED', {
        actorType: 'USER',
        actorUserId,
        eventType: 'ACKNOWLEDGED',
        summary: 'Incident acknowledged',
        comment,
        expectedVersion,
        correlationId,
      });
    },

    async startInvestigation(
      scope: IncidentScope,
      incidentId: string,
      actorUserId: string,
      expectedVersion?: number,
      comment?: string | null,
      correlationId?: string,
    ) {
      return transitionIncident(scope, incidentId, 'INVESTIGATING', {
        actorType: 'USER',
        actorUserId,
        eventType: 'INVESTIGATION_STARTED',
        summary: 'Investigation started',
        comment,
        expectedVersion,
        correlationId,
      });
    },

    async resolveManual(
      scope: IncidentScope,
      incidentId: string,
      actorUserId: string,
      expectedVersion?: number,
      comment?: string | null,
      correlationId?: string,
    ) {
      const resolved = await transitionIncident(scope, incidentId, 'RESOLVED', {
        actorType: 'USER',
        actorUserId,
        eventType: 'RESOLVED_MANUAL',
        summary: 'Incident resolved manually',
        comment,
        expectedVersion,
        correlationId,
      });
      onIncidentEvent?.({
        type: 'INCIDENT_RESOLVED',
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        environmentId: scope.environmentId,
        incidentId: resolved.id,
        severity: resolved.severity,
        title: `Resolved: ${resolved.title}`,
        message: 'The incident has been marked resolved.',
        dedupeKey: `incident:${resolved.id}:resolved:v${resolved.version}`,
        correlationId,
      });
      return resolved;
    },

    async reopen(
      scope: IncidentScope,
      incidentId: string,
      actorUserId: string,
      expectedVersion?: number,
      comment?: string | null,
      correlationId?: string,
    ) {
      return transitionIncident(scope, incidentId, 'OPEN', {
        actorType: 'USER',
        actorUserId,
        eventType: 'REOPENED',
        summary: 'Incident reopened',
        comment,
        expectedVersion,
        correlationId,
      });
    },

    async assign(
      scope: IncidentScope,
      incidentId: string,
      actorUserId: string,
      assignedToUserId: string | null,
      expectedVersion?: number,
      correlationId?: string,
    ) {
      return prisma.$transaction(async (tx) => {
        const current = await tx.incident.findFirst({
          where: {
            id: incidentId,
            workspaceId: scope.workspaceId,
            projectId: scope.projectId,
            environmentId: scope.environmentId,
          },
        });
        if (!current) throw new NotFoundError('Incident not found');
        if (expectedVersion !== undefined && current.version !== expectedVersion) {
          throw new ConflictError(
            'Incident was modified concurrently; refresh and try again',
            'INCIDENT_VERSION_CONFLICT',
          );
        }

        const updated = await tx.incident.update({
          where: { id: current.id },
          data: { assignedToUserId, version: { increment: 1 } },
        });
        await tx.incidentTimelineEvent.create({
          data: {
            incidentId: current.id,
            workspaceId: scope.workspaceId,
            actorType: 'USER',
            actorUserId,
            eventType: 'ASSIGNED',
            summary: assignedToUserId ? 'Incident assigned' : 'Incident unassigned',
            metadata: { assignedToUserId },
          },
        });
        await auditService.record(tx, {
          workspaceId: scope.workspaceId,
          actorUserId,
          action: 'INCIDENT_ASSIGNED',
          resourceType: 'INCIDENT',
          resourceId: current.id,
          correlationId,
          metadata: { assignedToUserId },
        });
        return updated;
      });
    },

    async changeSeverity(
      scope: IncidentScope,
      incidentId: string,
      actorUserId: string,
      severity: IncidentSeverity,
      expectedVersion?: number,
      comment?: string | null,
      correlationId?: string,
    ) {
      const updated = await prisma.$transaction(async (tx) => {
        const current = await tx.incident.findFirst({
          where: {
            id: incidentId,
            workspaceId: scope.workspaceId,
            projectId: scope.projectId,
            environmentId: scope.environmentId,
          },
        });
        if (!current) throw new NotFoundError('Incident not found');
        if (expectedVersion !== undefined && current.version !== expectedVersion) {
          throw new ConflictError(
            'Incident was modified concurrently; refresh and try again',
            'INCIDENT_VERSION_CONFLICT',
          );
        }

        const inner = await tx.incident.update({
          where: { id: current.id },
          data: { severity, version: { increment: 1 } },
        });
        await tx.incidentTimelineEvent.create({
          data: {
            incidentId: current.id,
            workspaceId: scope.workspaceId,
            actorType: 'USER',
            actorUserId,
            eventType: 'SEVERITY_CHANGED',
            summary: `Severity changed from ${current.severity} to ${severity}`,
            comment: comment ?? null,
            metadata: { from: current.severity, to: severity },
          },
        });
        await auditService.record(tx, {
          workspaceId: scope.workspaceId,
          actorUserId,
          action: 'INCIDENT_SEVERITY_CHANGED',
          resourceType: 'INCIDENT',
          resourceId: current.id,
          correlationId,
          metadata: { from: current.severity, to: severity },
        });
        return { updated: inner, prevSeverity: current.severity };
      });
      onIncidentEvent?.({
        type: 'INCIDENT_SEVERITY_CHANGED',
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        environmentId: scope.environmentId,
        incidentId: updated.updated.id,
        severity: updated.updated.severity,
        title: `Severity updated: ${updated.updated.title}`,
        message: `Incident severity changed from ${updated.prevSeverity} to ${severity}.`,
        dedupeKey: `incident:${updated.updated.id}:severity:v${updated.updated.version}`,
        correlationId,
      });
      return updated.updated;
    },

    async addComment(
      scope: IncidentScope,
      incidentId: string,
      actorUserId: string,
      comment: string,
      correlationId?: string,
    ) {
      const current = await prisma.incident.findFirst({
        where: {
          id: incidentId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
        },
        select: { id: true },
      });
      if (!current) throw new NotFoundError('Incident not found');

      return prisma.$transaction(async (tx) => {
        const ev = await tx.incidentTimelineEvent.create({
          data: {
            incidentId: current.id,
            workspaceId: scope.workspaceId,
            actorType: 'USER',
            actorUserId,
            eventType: 'COMMENT_ADDED',
            summary: 'Investigation note added',
            comment,
          },
        });
        await auditService.record(tx, {
          workspaceId: scope.workspaceId,
          actorUserId,
          action: 'INCIDENT_COMMENT_ADDED',
          resourceType: 'INCIDENT',
          resourceId: current.id,
          correlationId,
        });
        return ev;
      });
    },

    async listRules(scope: IncidentScope, serviceId?: string) {
      await ensureActiveEnvironment(scope);
      return resolveEffectiveRules(scope, serviceId);
    },

    async upsertRule(
      scope: IncidentScope,
      actorUserId: string,
      input: {
        serviceId?: string | null;
        ruleType: IncidentRuleType;
        isEnabled: boolean;
        severity: IncidentSeverity;
        thresholdValue: number;
        evaluationWindowSeconds: number;
        minSampleSize: number;
        consecutiveTriggerWindows: number;
        consecutiveRecoveryWindows: number;
        cooldownSeconds: number;
      },
      correlationId?: string,
    ) {
      await ensureActiveEnvironment(scope);
      const targetServiceId = input.serviceId ?? null;
      if (targetServiceId) {
        const svc = await prisma.monitoredService.findFirst({
          where: {
            id: targetServiceId,
            workspaceId: scope.workspaceId,
            projectId: scope.projectId,
            environmentId: scope.environmentId,
            archivedAt: null,
          },
          select: { id: true },
        });
        if (!svc) throw new NotFoundError('Monitored service not found');
      }

      const existing = await prisma.incidentRule.findFirst({
        where: {
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          serviceId: targetServiceId,
          ruleType: input.ruleType,
        },
      });

      const saved = existing
        ? await prisma.incidentRule.update({
            where: { id: existing.id },
            data: {
              isEnabled: input.isEnabled,
              severity: input.severity,
              thresholdValue: input.thresholdValue,
              evaluationWindowSeconds: input.evaluationWindowSeconds,
              minSampleSize: input.minSampleSize,
              consecutiveTriggerWindows: input.consecutiveTriggerWindows,
              consecutiveRecoveryWindows: input.consecutiveRecoveryWindows,
              cooldownSeconds: input.cooldownSeconds,
              updatedById: actorUserId,
            },
          })
        : await prisma.incidentRule.create({
            data: {
              workspaceId: scope.workspaceId,
              projectId: scope.projectId,
              environmentId: scope.environmentId,
              serviceId: targetServiceId,
              ruleType: input.ruleType,
              isEnabled: input.isEnabled,
              severity: input.severity,
              thresholdValue: input.thresholdValue,
              evaluationWindowSeconds: input.evaluationWindowSeconds,
              minSampleSize: input.minSampleSize,
              consecutiveTriggerWindows: input.consecutiveTriggerWindows,
              consecutiveRecoveryWindows: input.consecutiveRecoveryWindows,
              cooldownSeconds: input.cooldownSeconds,
              updatedById: actorUserId,
            },
          });

      await auditService.record(prisma, {
        workspaceId: scope.workspaceId,
        actorUserId,
        action: 'INCIDENT_RULE_UPDATED',
        resourceType: 'INCIDENT_RULE',
        resourceId: saved.id,
        correlationId,
        metadata: {
          ruleType: input.ruleType,
          serviceId: targetServiceId,
          isEnabled: input.isEnabled,
          thresholdValue: input.thresholdValue,
          severity: input.severity,
        },
      });

      return saved;
    },

    /**
     * Evaluates all 7 built-in deterministic rules for every active service in an environment.
     * Safe under repeated/concurrent calls via persisted `lastEvaluatedWindowEnd` + active dedupe index.
     */
    async evaluateEnvironment(scope: IncidentScope, now = new Date()) {
      await ensureActiveEnvironment(scope);
      const services = await prisma.monitoredService.findMany({
        where: {
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          archivedAt: null,
        },
      });

      let opened = 0;
      let resolved = 0;
      let evaluated = 0;

      for (const svc of services) {
        const rules = await resolveEffectiveRules(scope, svc.id);
        for (const rule of rules) {
          const windowMs = rule.evaluationWindowSeconds * 1000;
          const windowEndMs = Math.floor(now.getTime() / windowMs) * windowMs;
          const windowEnd = new Date(windowEndMs);
          const windowStart = new Date(windowEndMs - windowMs);

          const observations: Array<{
            instanceId: string;
            value: number | null;
            sampleSize: number;
          }> = [];

          if (rule.ruleType === 'SERVICE_DOWN') {
            if (
              !svc.isEnabled ||
              svc.currentStatus === 'PAUSED' ||
              svc.currentStatus === 'UNKNOWN'
            ) {
              observations.push({ instanceId: '', value: null, sampleSize: 0 });
            } else {
              observations.push({
                instanceId: '',
                value: svc.currentStatus === 'DOWN' ? 1 : 0,
                sampleSize: 1,
              });
            }
          } else if (rule.ruleType === 'SERVICE_DEGRADED') {
            if (
              !svc.isEnabled ||
              svc.currentStatus === 'PAUSED' ||
              svc.currentStatus === 'UNKNOWN'
            ) {
              observations.push({ instanceId: '', value: null, sampleSize: 0 });
            } else {
              observations.push({
                instanceId: '',
                value: svc.currentStatus === 'DEGRADED' ? 1 : 0,
                sampleSize: 1,
              });
            }
          } else if (rule.ruleType === 'ERROR_LOG_BURST') {
            const count = await prisma.logEntry.count({
              where: {
                serviceId: svc.id,
                level: { in: ['ERROR', 'FATAL'] },
                timestamp: { gt: windowStart, lte: windowEnd },
              },
            });
            observations.push({ instanceId: '', value: count, sampleSize: Math.max(1, count) });
          } else if (
            rule.ruleType === 'HIGH_SERVER_ERROR_RATE' ||
            rule.ruleType === 'HIGH_LATENCY'
          ) {
            const intervals = await prisma.serviceMetricInterval.findMany({
              where: {
                serviceId: svc.id,
                intervalEnd: { gt: windowStart, lte: windowEnd },
              },
            });
            if (intervals.length === 0) {
              observations.push({ instanceId: '', value: null, sampleSize: 0 });
            } else {
              const agg = aggregateMetricIntervals(intervals);
              observations.push({
                instanceId: '',
                value:
                  rule.ruleType === 'HIGH_SERVER_ERROR_RATE'
                    ? agg.serverErrorRatePercent
                    : agg.p95LatencyMs,
                sampleSize: agg.totalRequests,
              });
            }
          } else if (rule.ruleType === 'HIGH_CPU_USAGE' || rule.ruleType === 'HIGH_MEMORY_USAGE') {
            const intervals = await prisma.serviceMetricInterval.findMany({
              where: {
                serviceId: svc.id,
                intervalEnd: { gt: windowStart, lte: windowEnd },
              },
            });
            const byInst = new Map<string, typeof intervals>();
            for (const row of intervals) {
              const arr = byInst.get(row.instanceId);
              if (arr) arr.push(row);
              else byInst.set(row.instanceId, [row]);
            }
            for (const [instId, rows] of byInst.entries()) {
              const agg = aggregateMetricIntervals(rows);
              const val =
                rule.ruleType === 'HIGH_CPU_USAGE'
                  ? agg.avgCpuPercent
                  : agg.avgMemoryRssBytes === null
                    ? null
                    : Math.round((agg.avgMemoryRssBytes / (1024 * 1024)) * 10) / 10;
              observations.push({ instanceId: instId, value: val, sampleSize: rows.length });
            }
          }

          for (const obs of observations) {
            evaluated += 1;
            const activeIncident = await prisma.incident.findFirst({
              where: {
                serviceId: svc.id,
                ruleType: rule.ruleType as IncidentRuleType,
                instanceId: obs.instanceId || null,
                status: { not: 'RESOLVED' },
              },
            });
            const state = await prisma.incidentRuleEvaluationState.findUnique({
              where: {
                serviceId_ruleType_instanceId: {
                  serviceId: svc.id,
                  ruleType: rule.ruleType as IncidentRuleType,
                  instanceId: obs.instanceId,
                },
              },
            });

            const outcome = evaluateRuleWindow({
              rule,
              windowEnd,
              lastEvaluatedWindowEnd: state?.lastEvaluatedWindowEnd ?? null,
              consecutiveBreaches: state?.consecutiveBreaches ?? 0,
              consecutiveRecoveries: state?.consecutiveRecoveries ?? 0,
              lastTriggeredAt: state?.lastTriggeredAt ?? null,
              hasActiveIncident: Boolean(activeIncident),
              observedValue: obs.value,
              sampleSize: obs.sampleSize,
              now,
            });

            if (outcome.action === 'SKIP_DUPLICATE_WINDOW' || outcome.action === 'SKIP_DISABLED') {
              continue;
            }

            await prisma.incidentRuleEvaluationState.upsert({
              where: {
                serviceId_ruleType_instanceId: {
                  serviceId: svc.id,
                  ruleType: rule.ruleType as IncidentRuleType,
                  instanceId: obs.instanceId,
                },
              },
              create: {
                workspaceId: scope.workspaceId,
                projectId: scope.projectId,
                environmentId: scope.environmentId,
                serviceId: svc.id,
                ruleType: rule.ruleType as IncidentRuleType,
                instanceId: obs.instanceId,
                lastEvaluatedWindowEnd: outcome.nextLastEvaluatedWindowEnd,
                consecutiveBreaches: outcome.nextConsecutiveBreaches,
                consecutiveRecoveries: outcome.nextConsecutiveRecoveries,
                lastObservedValue: obs.value,
                lastTriggeredAt: outcome.action === 'OPEN_INCIDENT' ? now : null,
              },
              update: {
                lastEvaluatedWindowEnd: outcome.nextLastEvaluatedWindowEnd,
                consecutiveBreaches: outcome.nextConsecutiveBreaches,
                consecutiveRecoveries: outcome.nextConsecutiveRecoveries,
                lastObservedValue: obs.value,
                ...(outcome.action === 'OPEN_INCIDENT' ? { lastTriggeredAt: now } : {}),
              },
            });

            if (outcome.action === 'OPEN_INCIDENT' && !activeIncident) {
              try {
                await prisma.$transaction(async (tx) => {
                  const inc = await tx.incident.create({
                    data: {
                      workspaceId: scope.workspaceId,
                      projectId: scope.projectId,
                      environmentId: scope.environmentId,
                      serviceId: svc.id,
                      ruleType: rule.ruleType as IncidentRuleType,
                      instanceId: obs.instanceId || null,
                      title: `${rule.label}: ${svc.name}${obs.instanceId ? ` (${obs.instanceId})` : ''}`,
                      description: `Observed ${obs.value} ${rule.unit} (threshold ${rule.thresholdValue} ${rule.unit}) across ${rule.consecutiveTriggerWindows} consecutive window(s).`,
                      severity: rule.severity as IncidentSeverity,
                      status: 'OPEN',
                      source: 'SYSTEM',
                      triggerValue: obs.value,
                      thresholdValue: rule.thresholdValue,
                    },
                  });
                  await tx.incidentTimelineEvent.create({
                    data: {
                      incidentId: inc.id,
                      workspaceId: scope.workspaceId,
                      actorType: 'SYSTEM',
                      eventType: 'CREATED_AUTO',
                      summary: `Triggered by ${rule.label} rule`,
                      toStatus: 'OPEN',
                      metadata: {
                        ruleType: rule.ruleType,
                        observedValue: obs.value,
                        thresholdValue: rule.thresholdValue,
                        unit: rule.unit,
                      },
                    },
                  });
                });
                opened += 1;
              } catch {
                // Partial unique index guarantees no duplicate active auto-incidents under concurrency.
              }
            } else if (outcome.action === 'RESOLVE_INCIDENT' && activeIncident) {
              await transitionIncident(scope, activeIncident.id, 'RESOLVED', {
                actorType: 'SYSTEM',
                eventType: 'RESOLVED_AUTO',
                summary: `Auto-resolved after ${rule.consecutiveRecoveryWindows} healthy window(s)`,
                comment: `Latest observed value: ${obs.value} ${rule.unit} (threshold ${rule.thresholdValue} ${rule.unit}).`,
                expectedVersion: activeIncident.version,
              }).catch(() => undefined);
              resolved += 1;
            }
          }
        }
      }

      return { evaluated, opened, resolved };
    },
  };
}

export type IncidentService = ReturnType<typeof createIncidentService>;
