import { buildScheduledExecutionId, computeNextAnchoredSlot } from '@tracepilot/monitoring';
import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import {
  buildDiagnosticsKeys,
  PROBE_JOB_NAME,
  type MonitoringWorkerConfig,
} from './monitoring.config.js';
import type { MonitoringRepository } from './monitoring.repository.js';
import type { MonitoringDispatchResult, ScheduledCheckJobPayload } from './monitoring.types.js';

export interface MonitoringDispatcherDeps {
  repository: MonitoringRepository;
  probeQueue: Queue<ScheduledCheckJobPayload>;
  redis: Redis;
  config: MonitoringWorkerConfig;
  logger: Logger;
  now?: () => Date;
}

export function createMonitoringDispatcher(deps: MonitoringDispatcherDeps) {
  const { repository, probeQueue, redis, config, logger } = deps;
  const nowFn = deps.now ?? (() => new Date());
  const keys = buildDiagnosticsKeys(config.lockPrefix);

  return async function runDispatchPass(): Promise<MonitoringDispatchResult> {
    const now = nowFn();
    const claimed = await repository.claimDueServices(
      now,
      config.batchSize,
      config.dispatchLeaseMs,
    );

    const result: MonitoringDispatchResult = {
      claimed: claimed.length,
      dispatched: 0,
      skippedExisting: 0,
      releasedOnError: 0,
      missedSlotsCoalesced: 0,
    };

    for (const service of claimed) {
      const slot = computeNextAnchoredSlot({
        currentAnchor: service.nextCheckAt,
        intervalSeconds: service.checkIntervalSeconds,
        now,
        jitterMaxMs: Math.min(1000, service.checkIntervalSeconds * 50),
      });

      const slotEpochSeconds = Math.floor(slot.scheduledAt.getTime() / 1000);
      const executionId = buildScheduledExecutionId(
        service.id,
        service.configurationVersion,
        slotEpochSeconds,
      );

      if (slot.missedSlots > 0) {
        result.missedSlotsCoalesced += slot.missedSlots;
      }

      try {
        // Minimal payload only — worker reloads authorized target URL & settings from PostgreSQL.
        const existingJob = await probeQueue.getJob(executionId);
        if (existingJob) {
          result.skippedExisting += 1;
        } else {
          await probeQueue.add(
            PROBE_JOB_NAME,
            {
              serviceId: service.id,
              configurationVersion: service.configurationVersion,
              scheduledAt: slot.scheduledAt.toISOString(),
              executionId,
            },
            {
              jobId: executionId,
              attempts: config.jobAttempts,
              backoff: { type: 'exponential', delay: config.jobRetryDelayMs },
              removeOnComplete: { age: 3600, count: 500 },
              removeOnFail: { age: 86400, count: 500 },
            },
          );
          result.dispatched += 1;
        }

        await repository.markServiceDispatched({
          serviceId: service.id,
          configurationVersion: service.configurationVersion,
          scheduledAt: slot.scheduledAt,
          nextCheckAt: slot.nextCheckAt,
        });
      } catch (err) {
        result.releasedOnError += 1;
        // Release DB lease so the next dispatcher tick automatically retries enqueueing.
        await repository.releaseServiceLease(service.id).catch(() => {});
        logger.warn(
          {
            serviceId: service.id,
            executionId,
            err: err instanceof Error ? err.message : String(err),
          },
          'Failed to enqueue scheduled health check; lease released for retry',
        );
      }
    }

    if (result.dispatched > 0 || result.missedSlotsCoalesced > 0 || result.releasedOnError > 0) {
      logger.info(result, 'Monitoring dispatch pass completed');
    }

    // Record scheduler heartbeat in Redis with bounded TTL (no secrets or URLs).
    const heartbeatPayload = JSON.stringify({
      lastRunAt: now.toISOString(),
      claimed: result.claimed,
      dispatched: result.dispatched,
      skippedExisting: result.skippedExisting,
      releasedOnError: result.releasedOnError,
      missedSlotsCoalesced: result.missedSlotsCoalesced,
    });
    await redis
      .set(keys.schedulerHeartbeat, heartbeatPayload, 'EX', config.heartbeatTtlSec)
      .catch(() => {});

    return result;
  };
}
