import crypto from 'node:crypto';
import {
  calculateNextHealthState,
  executeHttpProbe,
  MONITORING_EVENTS_CHANNEL,
  validateMonitoringTarget,
  type MonitoringRealtimeEvent,
} from '@tracepilot/monitoring';
import type { Job } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { z } from 'zod';
import { buildDiagnosticsKeys, type MonitoringWorkerConfig } from './monitoring.config.js';
import type { MonitoringRepository } from './monitoring.repository.js';
import type { ScheduledCheckJobPayload, ScheduledCheckResult } from './monitoring.types.js';

export const scheduledCheckPayloadSchema = z.object({
  serviceId: z.string().uuid(),
  configurationVersion: z.number().int().min(1),
  scheduledAt: z.string().datetime({ offset: true }),
  executionId: z
    .string()
    .min(8)
    .max(128)
    .regex(/^[A-Za-z0-9_-]+$/),
});

const RELEASE_LOCK_LUA = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
  else
    return 0
  end
`;

export interface MonitoringProcessorDeps {
  repository: MonitoringRepository;
  redis: Redis;
  config: MonitoringWorkerConfig;
  logger: Logger;
  probeFn?: typeof executeHttpProbe;
  now?: () => Date;
}

export function createMonitoringProcessor(deps: MonitoringProcessorDeps) {
  const { repository, redis, config, logger } = deps;
  const probeFn = deps.probeFn ?? executeHttpProbe;
  const nowFn = deps.now ?? (() => new Date());
  const keys = buildDiagnosticsKeys(config.lockPrefix);

  return async function processScheduledCheck(
    job: Job<ScheduledCheckJobPayload, ScheduledCheckResult>,
  ): Promise<ScheduledCheckResult> {
    const payload = scheduledCheckPayloadSchema.parse(job.data);
    const scheduledAt = new Date(payload.scheduledAt);
    const startedAt = nowFn();
    const schedulingDelayMs = Math.max(0, startedAt.getTime() - scheduledAt.getTime());

    // 1. Check execution idempotency early (fast path for Redis redelivery after persistence).
    const alreadyPersisted = await repository.hasExecutionId(payload.executionId);
    if (alreadyPersisted) {
      logger.debug(
        { executionId: payload.executionId, serviceId: payload.serviceId },
        'Skipping duplicate scheduled execution already persisted in PostgreSQL',
      );
      return {
        executionId: payload.executionId,
        serviceId: payload.serviceId,
        status: 'skipped_duplicate',
        schedulingDelayMs,
      };
    }

    // 2. Load fresh authoritative service & parent state from PostgreSQL.
    const service = await repository.findServiceForExecution(payload.serviceId);
    if (
      !service ||
      !service.isEnabled ||
      service.archivedAt !== null ||
      service.projectArchivedAt !== null ||
      service.workspaceArchivedAt !== null
    ) {
      return {
        executionId: payload.executionId,
        serviceId: payload.serviceId,
        status: 'skipped_inactive',
        schedulingDelayMs,
      };
    }

    // 3. Reject stale configuration versions (changed, paused, resumed, or interval updated).
    if (service.configurationVersion !== payload.configurationVersion) {
      return {
        executionId: payload.executionId,
        serviceId: payload.serviceId,
        status: 'skipped_stale',
        schedulingDelayMs,
      };
    }

    // 4. Revalidate target policy immediately before probing.
    const policyCheck = validateMonitoringTarget(service.targetUrl, config.policy);
    if (!policyCheck.allowed) {
      logger.warn(
        {
          serviceId: service.id,
          executionId: payload.executionId,
          reason: policyCheck.reason,
        },
        'Scheduled target rejected by monitoring policy',
      );
      const completedAt = nowFn();
      await repository.persistScheduledCheckAndTransition({
        service,
        executionId: payload.executionId,
        configurationVersion: payload.configurationVersion,
        scheduledAt,
        startedAt,
        completedAt,
        latencyMs: 0,
        httpStatusCode: null,
        outcome: 'FAILURE',
        failureCategory: 'TARGET_DISALLOWED',
        safeErrorMessage: policyCheck.safeErrorMessage,
        computeTransition: (fresh) =>
          calculateNextHealthState({
            ...fresh,
            outcome: 'FAILURE',
            failureCategory: 'TARGET_DISALLOWED',
            checkedAt: completedAt,
          }),
      });
      return {
        executionId: payload.executionId,
        serviceId: service.id,
        status: 'skipped_policy',
        outcome: 'FAILURE',
        failureCategory: 'TARGET_DISALLOWED',
        schedulingDelayMs,
      };
    }

    // 5. Acquire shared per-service lock (same key format as API manual checks).
    const lockKey = `${config.lockPrefix}:lock:${service.id}`;
    const lockToken = crypto.randomUUID();
    const lockTtlSec = Math.max(
      5,
      Math.ceil(Math.max(config.lockTtlMs, service.timeoutMs + 5000) / 1000),
    );

    const acquired = await redis.set(lockKey, lockToken, 'EX', lockTtlSec, 'NX');
    if (acquired !== 'OK') {
      // Transient contention with manual or concurrent check -> BullMQ retries with backoff.
      throw new Error(`CHECK_LOCK_CONTENDED:${service.id}`);
    }

    try {
      // 6. Execute HTTP/HTTPS probe strictly OUTSIDE any database transaction.
      // Valid target failures (503, TIMEOUT, CONNECTION_ERROR) are legitimate observations
      // and complete the job normally — they are NEVER retried as queue infrastructure errors.
      const probeResult = await probeFn({
        targetUrl: service.targetUrl,
        httpMethod: service.httpMethod,
        expectedStatusCode: service.expectedStatusCode,
        timeoutMs: service.timeoutMs,
        maxResponseBytes: config.maxResponseBytes,
        policy: config.policy,
      });

      // 7. Atomically persist health_checks row (ON CONFLICT DO NOTHING) & update state if version matches.
      const persisted = await repository.persistScheduledCheckAndTransition({
        service,
        executionId: payload.executionId,
        configurationVersion: payload.configurationVersion,
        scheduledAt,
        startedAt: probeResult.startedAt,
        completedAt: probeResult.completedAt,
        latencyMs: probeResult.latencyMs,
        httpStatusCode: probeResult.httpStatusCode,
        outcome: probeResult.outcome,
        failureCategory: probeResult.failureCategory,
        safeErrorMessage: probeResult.safeErrorMessage,
        computeTransition: (fresh) =>
          calculateNextHealthState({
            ...fresh,
            outcome: probeResult.outcome,
            failureCategory: probeResult.failureCategory,
            checkedAt: probeResult.completedAt,
          }),
      });

      // 8. Record worker heartbeat in Redis with TTL.
      const workerHeartbeat = JSON.stringify({
        lastProcessedAt: probeResult.completedAt.toISOString(),
        lastExecutionId: payload.executionId,
        lastSchedulingDelayMs: schedulingDelayMs,
      });
      await redis
        .set(keys.workerHeartbeat, workerHeartbeat, 'EX', config.heartbeatTtlSec)
        .catch(() => {});

      // 9. Publish compact event via Redis Pub/Sub STRICTLY AFTER DB commit.
      if (persisted.inserted) {
        const occurredAt = probeResult.completedAt.toISOString();
        const checkEvent: MonitoringRealtimeEvent = {
          eventId: crypto.randomUUID(),
          type: 'health.check.completed',
          occurredAt,
          workspaceId: service.workspaceId,
          projectId: service.projectId,
          environmentId: service.environmentId,
          serviceId: service.id,
          payload: {
            currentStatus: persisted.nextServiceStatus ?? service.currentStatus,
            previousStatus: service.currentStatus,
            configurationVersion: payload.configurationVersion,
            executionId: payload.executionId,
            triggerType: 'SCHEDULED',
            outcome: probeResult.outcome,
            failureCategory: probeResult.failureCategory,
            httpStatusCode: probeResult.httpStatusCode,
            latencyMs: probeResult.latencyMs,
            startedAt: probeResult.startedAt.toISOString(),
            completedAt: occurredAt,
          },
        };
        await redis.publish(MONITORING_EVENTS_CHANNEL, JSON.stringify(checkEvent)).catch(() => {});

        if (
          persisted.transitionApplied &&
          persisted.nextServiceStatus &&
          persisted.nextServiceStatus !== service.currentStatus
        ) {
          const statusEvent: MonitoringRealtimeEvent = {
            eventId: crypto.randomUUID(),
            type: 'service.status.changed',
            occurredAt,
            workspaceId: service.workspaceId,
            projectId: service.projectId,
            environmentId: service.environmentId,
            serviceId: service.id,
            payload: {
              currentStatus: persisted.nextServiceStatus,
              previousStatus: service.currentStatus,
              configurationVersion: payload.configurationVersion,
              latencyMs: probeResult.latencyMs,
            },
          };
          await redis
            .publish(MONITORING_EVENTS_CHANNEL, JSON.stringify(statusEvent))
            .catch(() => {});
        }
      }

      logger.info(
        {
          jobId: job.id,
          executionId: payload.executionId,
          serviceId: service.id,
          outcome: probeResult.outcome,
          httpStatusCode: probeResult.httpStatusCode,
          failureCategory: probeResult.failureCategory,
          latencyMs: probeResult.latencyMs,
          schedulingDelayMs,
          inserted: persisted.inserted,
          transitionApplied: persisted.transitionApplied,
          nextServiceStatus: persisted.nextServiceStatus,
        },
        persisted.inserted
          ? 'Scheduled health check completed'
          : 'Duplicate scheduled health check ignored',
      );

      return {
        executionId: payload.executionId,
        serviceId: service.id,
        status: persisted.inserted ? 'completed' : 'skipped_duplicate',
        outcome: probeResult.outcome,
        failureCategory: probeResult.failureCategory,
        httpStatusCode: probeResult.httpStatusCode,
        latencyMs: probeResult.latencyMs,
        nextServiceStatus: persisted.nextServiceStatus ?? undefined,
        schedulingDelayMs,
      };
    } finally {
      await redis.eval(RELEASE_LOCK_LUA, 1, lockKey, lockToken).catch(() => {});
    }
  };
}
