import type { MonitoringPolicyConfig } from '@tracepilot/monitoring';
import type { WorkerEnv } from '../config/env.js';

export interface MonitoringWorkerConfig {
  enabled: boolean;
  dispatchIntervalMs: number;
  workerConcurrency: number;
  batchSize: number;
  queueName: string;
  controlQueueName: string;
  jobAttempts: number;
  jobRetryDelayMs: number;
  lockTtlMs: number;
  lockPrefix: string;
  retentionDays: number;
  cleanupBatchSize: number;
  retentionIntervalMs: number;
  maxResponseBytes: number;
  dispatchLeaseMs: number;
  heartbeatTtlSec: number;
  policy: MonitoringPolicyConfig;
  bullmqPrefix: string;
}

export function buildMonitoringConfig(env: WorkerEnv): MonitoringWorkerConfig {
  const approvedTargets = env.MONITORING_APPROVED_TARGETS.split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  return {
    enabled: env.MONITORING_ENABLED,
    dispatchIntervalMs: env.MONITORING_DISPATCH_INTERVAL_MS,
    workerConcurrency: env.MONITORING_WORKER_CONCURRENCY,
    batchSize: env.MONITORING_BATCH_SIZE,
    queueName: env.MONITORING_QUEUE_NAME,
    controlQueueName: env.MONITORING_CONTROL_QUEUE_NAME,
    jobAttempts: env.MONITORING_JOB_ATTEMPTS,
    jobRetryDelayMs: env.MONITORING_RETRY_DELAY_MS,
    lockTtlMs: env.MONITORING_LOCK_TTL_MS,
    lockPrefix: env.MONITORING_LOCK_PREFIX,
    retentionDays: env.MONITORING_RETENTION_DAYS,
    cleanupBatchSize: env.MONITORING_CLEANUP_BATCH_SIZE,
    retentionIntervalMs: env.MONITORING_RETENTION_INTERVAL_MS,
    maxResponseBytes: env.MONITORING_MAX_RESPONSE_BYTES,
    dispatchLeaseMs: Math.max(10_000, env.MONITORING_DISPATCH_INTERVAL_MS * 3),
    heartbeatTtlSec: Math.max(30, Math.ceil((env.MONITORING_DISPATCH_INTERVAL_MS * 4) / 1000)),
    policy: {
      approvedTargets,
      allowLoopbackTargets: env.MONITORING_ALLOW_LOOPBACK_TARGETS,
      isProduction: env.NODE_ENV === 'production',
    },
    bullmqPrefix: env.BULLMQ_PREFIX,
  };
}

export const DISPATCH_SCHEDULER_ID = 'monitoring-dispatch-scheduler';
export const RETENTION_SCHEDULER_ID = 'monitoring-retention-scheduler';
export const DISPATCH_JOB_NAME = 'dispatch-due-services';
export const RETENTION_JOB_NAME = 'cleanup-expired-checks';
export const PROBE_JOB_NAME = 'scheduled-health-check';

export function buildDiagnosticsKeys(prefix: string) {
  return {
    schedulerHeartbeat: `${prefix}:diagnostics:scheduler`,
    workerHeartbeat: `${prefix}:diagnostics:worker`,
  };
}
