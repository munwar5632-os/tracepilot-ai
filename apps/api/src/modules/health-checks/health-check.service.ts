import crypto from 'node:crypto';
import {
  calculateNextHealthState,
  computeExpectedCheckAccounting,
  executeHttpProbe,
  validateMonitoringTarget,
  type MonitoringPolicyConfig,
} from '@tracepilot/monitoring';
import type { Redis } from 'ioredis';
import type { CheckTriggerType } from '../../generated/prisma/enums.js';
import {
  ConflictError,
  NotFoundError,
  RateLimitError,
  ServiceUnavailableError,
  ValidationError,
} from '../../lib/errors.js';
import type { PrismaClient } from '../../lib/prisma.js';
import { isDatabaseUnavailableError, isExecutionIdConflict } from '../../lib/prisma-errors.js';
import { buildCursorPage, decodeCursor } from '../../utils/pagination.js';
import { AUDIT_ACTIONS, type AuditService } from '../audit/audit.service.js';
import type { MonitoringEventPublisher } from '../../realtime/realtime.publisher.js';
import { mapMonitoredService } from '../services/service.mapper.js';
import type { ServiceRepository } from '../services/service.repository.js';
import { mapHealthCheck } from './health-check.mapper.js';
import type { HealthCheckRepository } from './health-check.repository.js';
import type {
  CheckAggregateDto,
  EnvironmentMonitoringOverviewDto,
  ServiceHealthSummaryDto,
  ServiceStatisticsDto,
  ServiceTimeSeriesDto,
} from './health-check.types.js';
import {
  BUCKET_DURATION_MS,
  DEFAULT_BUCKET_FOR_RANGE,
  RANGE_DURATION_MS,
  type ListHealthChecksQuery,
  type StatisticsQuery,
  type TimeSeriesQuery,
} from './health-check.validation.js';

function rethrowIfDbUnavailable(err: unknown): never {
  if (isDatabaseUnavailableError(err)) {
    throw new ServiceUnavailableError('Database service is temporarily unavailable.');
  }
  throw err;
}

function buildAggregate(
  rows: Array<{
    triggerType: CheckTriggerType;
    outcome: 'SUCCESS' | 'FAILURE';
    _count: { _all: number };
    _sum: { latencyMs: number | null };
  }>,
  filterTrigger?: CheckTriggerType,
): CheckAggregateDto {
  let successfulChecks = 0;
  let failedChecks = 0;
  let latencySum = 0;

  for (const row of rows) {
    if (filterTrigger && row.triggerType !== filterTrigger) continue;
    const count = row._count._all;
    latencySum += row._sum.latencyMs ?? 0;
    if (row.outcome === 'SUCCESS') successfulChecks += count;
    else failedChecks += count;
  }

  const totalChecks = successfulChecks + failedChecks;
  return {
    totalChecks,
    successfulChecks,
    failedChecks,
    averageLatencyMs: totalChecks > 0 ? Math.round(latencySum / totalChecks) : null,
    checkSuccessPercentage:
      totalChecks > 0 ? Math.round((successfulChecks / totalChecks) * 10000) / 100 : null,
  };
}

export interface HealthCheckServiceDeps {
  prisma: PrismaClient;
  redis: Redis;
  serviceRepository: ServiceRepository;
  healthCheckRepository: HealthCheckRepository;
  auditService: AuditService;
  policy: MonitoringPolicyConfig;
  cooldownSec: number;
  maxResponseBytes: number;
  keyPrefix?: string;
  eventPublisher?: MonitoringEventPublisher;
}

export function createHealthCheckService(deps: HealthCheckServiceDeps) {
  const {
    prisma,
    redis,
    serviceRepository,
    healthCheckRepository,
    auditService,
    policy,
    cooldownSec,
    maxResponseBytes,
    keyPrefix = 'tracepilot:monitoring',
    eventPublisher,
  } = deps;

  return {
    async executeManualCheck(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      executionId?: string;
      requestId: string;
    }) {
      const executionId = params.executionId ?? `manual-${crypto.randomUUID()}`;

      const service = await serviceRepository
        .findActiveById(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
        })
        .catch(rethrowIfDbUnavailable);

      if (!service) {
        throw new NotFoundError('Service not found.');
      }

      if (!service.isEnabled || service.currentStatus === 'PAUSED') {
        throw new ConflictError(
          'Cannot run a health check while monitoring is paused.',
          'SERVICE_PAUSED',
        );
      }

      // Check execution idempotency BEFORE cooldown/lock.
      if (params.executionId) {
        const existingCheck = await healthCheckRepository
          .findByExecutionId(prisma, params.executionId)
          .catch(rethrowIfDbUnavailable);
        if (existingCheck) {
          throw new ConflictError(
            'A health check with this execution ID already exists.',
            'DUPLICATE_EXECUTION_ID',
          );
        }
      }

      const policyCheck = validateMonitoringTarget(service.targetUrl, policy);
      if (!policyCheck.allowed) {
        throw new ValidationError(policyCheck.safeErrorMessage);
      }

      const lockKey = `${keyPrefix}:lock:${service.id}`;
      const cooldownKey = `${keyPrefix}:cooldown:${service.id}`;
      const lockToken = crypto.randomUUID();
      const lockTtlSec = Math.max(5, Math.ceil(service.timeoutMs / 1000) + 5);

      let acquired: string | null;
      try {
        acquired = await redis.set(lockKey, lockToken, 'EX', lockTtlSec, 'NX');
      } catch {
        throw new ServiceUnavailableError('Health check coordination service is unavailable.');
      }

      if (acquired !== 'OK') {
        throw new ConflictError(
          'A manual health check is already running for this service.',
          'CHECK_IN_PROGRESS',
        );
      }

      try {
        const cooldownTtl = await redis.ttl(cooldownKey).catch(() => -1);
        if (cooldownTtl > 0) {
          throw new RateLimitError(
            cooldownTtl,
            `Please wait ${cooldownTtl}s before running another manual check.`,
          );
        }

        // Record audit event & set cooldown right before firing the external HTTP probe.
        await auditService
          .record(prisma, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.SERVICE_MANUAL_CHECK_REQUESTED,
            resourceType: 'monitored_service',
            resourceId: service.id,
            correlationId: params.requestId,
            metadata: {
              projectId: params.projectId,
              environmentId: params.environmentId,
              executionId,
            },
          })
          .catch(() => {
            // Do not fail check execution solely on non-transactional pre-audit failure.
          });

        if (cooldownSec > 0) {
          await redis.set(cooldownKey, '1', 'EX', cooldownSec).catch(() => {});
        }

        // Execute real HTTP probe strictly OUTSIDE any database transaction.
        const probeResult = await executeHttpProbe({
          targetUrl: service.targetUrl,
          httpMethod: service.httpMethod,
          expectedStatusCode: service.expectedStatusCode,
          timeoutMs: service.timeoutMs,
          maxResponseBytes,
          policy,
        });

        const persisted = await prisma
          .$transaction(async (tx) => {
            const checkRow = await healthCheckRepository.create(tx, {
              workspaceId: service.workspaceId,
              projectId: service.projectId,
              environmentId: service.environmentId,
              serviceId: service.id,
              configurationVersion: service.configurationVersion,
              executionId,
              triggerType: 'MANUAL',
              scheduledAt: null,
              startedAt: probeResult.startedAt,
              completedAt: probeResult.completedAt,
              latencyMs: probeResult.latencyMs,
              httpStatusCode: probeResult.httpStatusCode,
              outcome: probeResult.outcome,
              failureCategory: probeResult.failureCategory,
              safeErrorMessage: probeResult.safeErrorMessage,
            });

            // Re-read current service row inside transaction to compute transitions against latest state.
            const fresh = await serviceRepository.findActiveById(tx, {
              workspaceId: service.workspaceId,
              projectId: service.projectId,
              environmentId: service.environmentId,
              serviceId: service.id,
            });

            if (
              fresh &&
              fresh.isEnabled &&
              fresh.configurationVersion === service.configurationVersion
            ) {
              const transition = calculateNextHealthState({
                currentStatus: fresh.currentStatus,
                consecutiveFailures: fresh.consecutiveFailures,
                consecutiveSuccesses: fresh.consecutiveSuccesses,
                failureThreshold: fresh.failureThreshold,
                recoveryThreshold: fresh.recoveryThreshold,
                outcome: probeResult.outcome,
                failureCategory: probeResult.failureCategory,
                checkedAt: probeResult.completedAt,
              });

              if (transition.applied) {
                await serviceRepository.applyHealthTransitionIfVersionMatches(tx, {
                  serviceId: fresh.id,
                  workspaceId: fresh.workspaceId,
                  expectedConfigurationVersion: service.configurationVersion,
                  currentStatus: transition.nextStatus,
                  consecutiveFailures: transition.consecutiveFailures,
                  consecutiveSuccesses: transition.consecutiveSuccesses,
                  lastCheckedAt: probeResult.completedAt,
                  lastLatencyMs: probeResult.latencyMs,
                  ...(transition.updateLastSuccessfulAt
                    ? { lastSuccessfulAt: probeResult.completedAt }
                    : {}),
                  ...(transition.updateLastFailedAt
                    ? { lastFailedAt: probeResult.completedAt }
                    : {}),
                });
              }
            }

            const finalService = await serviceRepository.findActiveById(tx, {
              workspaceId: service.workspaceId,
              projectId: service.projectId,
              environmentId: service.environmentId,
              serviceId: service.id,
            });

            return { checkRow, finalService: finalService ?? service };
          })
          .catch((err) => {
            if (isExecutionIdConflict(err)) {
              throw new ConflictError(
                'A health check with this execution ID already exists.',
                'DUPLICATE_EXECUTION_ID',
              );
            }
            rethrowIfDbUnavailable(err);
          });

        const previousStatus = service.currentStatus;
        const nextStatus = persisted.finalService.currentStatus;
        await eventPublisher?.publish({
          type: 'health.check.completed',
          workspaceId: service.workspaceId,
          projectId: service.projectId,
          environmentId: service.environmentId,
          serviceId: service.id,
          payload: {
            currentStatus: nextStatus,
            previousStatus,
            configurationVersion: service.configurationVersion,
            checkId: persisted.checkRow.id,
            executionId: persisted.checkRow.executionId,
            triggerType: 'MANUAL',
            outcome: persisted.checkRow.outcome,
            failureCategory: persisted.checkRow.failureCategory,
            httpStatusCode: persisted.checkRow.httpStatusCode,
            latencyMs: persisted.checkRow.latencyMs,
            startedAt: persisted.checkRow.startedAt.toISOString(),
            completedAt: persisted.checkRow.completedAt.toISOString(),
          },
        });
        if (nextStatus !== previousStatus) {
          await eventPublisher?.publish({
            type: 'service.status.changed',
            workspaceId: service.workspaceId,
            projectId: service.projectId,
            environmentId: service.environmentId,
            serviceId: service.id,
            payload: {
              currentStatus: nextStatus,
              previousStatus,
              configurationVersion: service.configurationVersion,
              latencyMs: persisted.checkRow.latencyMs,
            },
          });
        }

        return {
          success: true as const,
          data: {
            check: mapHealthCheck(persisted.checkRow),
            service: mapMonitoredService(persisted.finalService),
          },
          requestId: params.requestId,
        };
      } finally {
        // Release lock only if we still own it.
        const releaseLua = `
          if redis.call('GET', KEYS[1]) == ARGV[1] then
            return redis.call('DEL', KEYS[1])
          else
            return 0
          end
        `;
        await redis.eval(releaseLua, 1, lockKey, lockToken).catch(() => {});
      }
    },

    async listChecks(params: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      query: ListHealthChecksQuery;
      requestId: string;
    }) {
      try {
        const service = await serviceRepository.findActiveById(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
        });
        if (!service) {
          throw new NotFoundError('Service not found.');
        }

        const cursor = params.query.cursor ? decodeCursor(params.query.cursor) : undefined;
        const rows = await healthCheckRepository.listByService(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
          limit: params.query.limit,
          cursor,
          from: params.query.from ? new Date(params.query.from) : undefined,
          to: params.query.to ? new Date(params.query.to) : undefined,
          outcome: params.query.outcome,
          failureCategory: params.query.failureCategory,
          triggerType: params.query.triggerType,
        });

        const page = buildCursorPage(rows, params.query.limit, (r) => r.startedAt);
        return {
          success: true as const,
          data: page.items.map(mapHealthCheck),
          pagination: page.pagination,
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async getHealthSummary(params: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      requestId: string;
    }) {
      try {
        const service = await serviceRepository.findActiveById(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
        });
        if (!service) {
          throw new NotFoundError('Service not found.');
        }

        const rows = await healthCheckRepository.summarizeByService(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
        });

        const overall = buildAggregate(rows);
        const manual = buildAggregate(rows, 'MANUAL');
        const scheduled = buildAggregate(rows, 'SCHEDULED');

        const summary: ServiceHealthSummaryDto = {
          serviceId: service.id,
          currentStatus: service.currentStatus,
          isEnabled: service.isEnabled,
          lastCheckedAt: service.lastCheckedAt ? service.lastCheckedAt.toISOString() : null,
          lastSuccessfulAt: service.lastSuccessfulAt
            ? service.lastSuccessfulAt.toISOString()
            : null,
          lastFailedAt: service.lastFailedAt ? service.lastFailedAt.toISOString() : null,
          lastLatencyMs: service.lastLatencyMs,
          consecutiveFailures: service.consecutiveFailures,
          consecutiveSuccesses: service.consecutiveSuccesses,
          totalEligibleChecks: overall.totalChecks,
          successfulChecks: overall.successfulChecks,
          failedChecks: overall.failedChecks,
          averageLatencyMs: overall.averageLatencyMs,
          checkSuccessPercentage: overall.checkSuccessPercentage,
          hasSufficientData: overall.totalChecks > 0,
          manual,
          scheduled,
        };

        return {
          success: true as const,
          data: { summary },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async getStatistics(params: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      query: StatisticsQuery;
      requestId: string;
    }) {
      try {
        const service = await serviceRepository.findActiveById(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
        });
        if (!service) {
          throw new NotFoundError('Service not found.');
        }

        const now = new Date();
        const to = params.query.to ? new Date(params.query.to) : now;
        const from = params.query.from
          ? new Date(params.query.from)
          : new Date(to.getTime() - RANGE_DURATION_MS[params.query.range]);

        const [agg, windows] = await Promise.all([
          healthCheckRepository.getScheduledStatistics(prisma, {
            workspaceId: params.workspaceId,
            projectId: params.projectId,
            environmentId: params.environmentId,
            serviceId: params.serviceId,
            from,
            to,
          }),
          serviceRepository.listMonitoringWindowsOverlapping(prisma, {
            workspaceId: params.workspaceId,
            serviceId: params.serviceId,
            rangeStart: from,
            rangeEnd: to,
          }),
        ]);

        const allAcct = computeExpectedCheckAccounting({
          windows,
          rangeStart: from,
          rangeEnd: to,
          serviceCreatedAt: service.createdAt,
          serviceArchivedAt: service.archivedAt,
          pendingGraceMs: 0,
          now: to,
        });
        const dueAcct = computeExpectedCheckAccounting({
          windows,
          rangeStart: from,
          rangeEnd: to,
          serviceCreatedAt: service.createdAt,
          serviceArchivedAt: service.archivedAt,
          pendingGraceMs: params.query.to ? 0 : 10_000,
          now,
        });

        const totalExpectedChecks = allAcct.totalExpectedChecks;
        const missingChecks = Math.max(0, dueAcct.totalExpectedChecks - agg.totalCompletedChecks);
        const monitoringCoveragePercentage =
          totalExpectedChecks > 0
            ? Math.round((agg.totalCompletedChecks / totalExpectedChecks) * 10000) / 100
            : null;
        const scheduledSuccessPercentage =
          agg.totalCompletedChecks > 0
            ? Math.round((agg.successfulChecks / agg.totalCompletedChecks) * 10000) / 100
            : null;

        const statistics: ServiceStatisticsDto = {
          serviceId: service.id,
          range: params.query.range,
          from: from.toISOString(),
          to: to.toISOString(),
          methodology: 'observed_scheduled_checks',
          hasSufficientData: agg.totalCompletedChecks > 0,
          totalExpectedChecks,
          pendingChecks: dueAcct.pendingChecks,
          totalCompletedChecks: agg.totalCompletedChecks,
          successfulChecks: agg.successfulChecks,
          failedChecks: agg.failedChecks,
          missingChecks,
          monitoringCoveragePercentage,
          scheduledSuccessPercentage,
          averageLatencyMs: agg.averageLatencyMs,
          minLatencyMs: agg.minLatencyMs,
          maxLatencyMs: agg.maxLatencyMs,
          p50LatencyMs: agg.p50LatencyMs,
          p95LatencyMs: agg.p95LatencyMs,
          p99LatencyMs: agg.p99LatencyMs,
          lastSuccessfulAt: service.lastSuccessfulAt
            ? service.lastSuccessfulAt.toISOString()
            : null,
          lastFailedAt: service.lastFailedAt ? service.lastFailedAt.toISOString() : null,
          currentConsecutiveFailures: service.consecutiveFailures,
        };

        return {
          success: true as const,
          data: { statistics },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async getTimeSeries(params: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      query: TimeSeriesQuery;
      requestId: string;
    }) {
      try {
        const service = await serviceRepository.findActiveById(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
        });
        if (!service) {
          throw new NotFoundError('Service not found.');
        }

        const bucket = params.query.bucket ?? DEFAULT_BUCKET_FOR_RANGE[params.query.range];

        const now = new Date();
        const to = params.query.to ? new Date(params.query.to) : now;
        const from = params.query.from
          ? new Date(params.query.from)
          : new Date(to.getTime() - RANGE_DURATION_MS[params.query.range]);

        const buckets = await healthCheckRepository.getScheduledTimeSeries(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
          from,
          to,
          bucketSeconds: Math.floor(BUCKET_DURATION_MS[bucket] / 1000),
        });

        const timeseries: ServiceTimeSeriesDto = {
          serviceId: service.id,
          range: params.query.range,
          bucket,
          from: from.toISOString(),
          to: to.toISOString(),
          buckets,
        };

        return {
          success: true as const,
          data: { timeseries },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async getLatestCheck(params: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      requestId: string;
    }) {
      try {
        const service = await serviceRepository.findActiveById(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
        });
        if (!service) {
          throw new NotFoundError('Service not found.');
        }

        const latest = await healthCheckRepository.findLatestByService(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
        });

        return {
          success: true as const,
          data: { check: latest ? mapHealthCheck(latest) : null },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async getEnvironmentOverview(params: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      query: StatisticsQuery;
      requestId: string;
    }) {
      try {
        const parent = await serviceRepository.findActiveParentEnvironment(
          prisma,
          params.workspaceId,
          params.projectId,
          params.environmentId,
        );
        if (!parent) {
          throw new NotFoundError('Environment not found.');
        }

        const now = new Date();
        const to = params.query.to ? new Date(params.query.to) : now;
        const from = params.query.from
          ? new Date(params.query.from)
          : new Date(to.getTime() - RANGE_DURATION_MS[params.query.range]);

        const [counts, agg] = await Promise.all([
          healthCheckRepository.getEnvironmentOverviewCounts(prisma, params),
          healthCheckRepository.getEnvironmentScheduledStats(prisma, {
            workspaceId: params.workspaceId,
            projectId: params.projectId,
            environmentId: params.environmentId,
            from,
            to,
          }),
        ]);

        const overview: EnvironmentMonitoringOverviewDto = {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          range: params.query.range,
          from: from.toISOString(),
          to: to.toISOString(),
          counts,
          scheduledSuccessPercentage:
            agg.totalCompletedChecks > 0
              ? Math.round((agg.successfulChecks / agg.totalCompletedChecks) * 10000) / 100
              : null,
          averageLatencyMs: agg.averageLatencyMs,
          p95LatencyMs: agg.p95LatencyMs,
          totalCompletedChecks: agg.totalCompletedChecks,
          successfulChecks: agg.successfulChecks,
          failedChecks: agg.failedChecks,
          hasSufficientData: agg.totalCompletedChecks > 0,
          lastCheckedAt: agg.lastCheckedAt,
        };

        return {
          success: true as const,
          data: { overview },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async getEnvironmentTimeSeries(params: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      query: TimeSeriesQuery;
      requestId: string;
    }) {
      try {
        const parent = await serviceRepository.findActiveParentEnvironment(
          prisma,
          params.workspaceId,
          params.projectId,
          params.environmentId,
        );
        if (!parent) {
          throw new NotFoundError('Environment not found.');
        }

        const bucket = params.query.bucket ?? DEFAULT_BUCKET_FOR_RANGE[params.query.range];

        const now = new Date();
        const to = params.query.to ? new Date(params.query.to) : now;
        const from = params.query.from
          ? new Date(params.query.from)
          : new Date(to.getTime() - RANGE_DURATION_MS[params.query.range]);

        const buckets = await healthCheckRepository.getEnvironmentScheduledTimeSeries(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          from,
          to,
          bucketSeconds: Math.floor(BUCKET_DURATION_MS[bucket] / 1000),
        });

        return {
          success: true as const,
          data: {
            timeseries: {
              workspaceId: params.workspaceId,
              projectId: params.projectId,
              environmentId: params.environmentId,
              range: params.query.range,
              bucket,
              from: from.toISOString(),
              to: to.toISOString(),
              buckets,
            },
          },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },
  };
}

export type HealthCheckService = ReturnType<typeof createHealthCheckService>;
