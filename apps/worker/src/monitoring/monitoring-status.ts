import { Queue } from 'bullmq';
import { getEnv } from '../config/env.js';
import { createRedisConnection } from '../config/redis.js';
import { buildDiagnosticsKeys, buildMonitoringConfig } from './monitoring.config.js';
import type { MonitoringDiagnostics } from './monitoring.types.js';

interface HeartbeatRecord {
  lastRunAt?: string;
  dispatched?: number;
  lastProcessedAt?: string;
  lastSchedulingDelayMs?: number;
}

function parseHeartbeat(raw: string | null): HeartbeatRecord | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as HeartbeatRecord;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const env = getEnv();
  const config = buildMonitoringConfig(env);
  const now = new Date();
  const keys = buildDiagnosticsKeys(config.lockPrefix);

  if (!config.enabled) {
    const disabled: MonitoringDiagnostics = {
      enabled: false,
      status: 'DISABLED',
      schedulerStatus: 'DISABLED',
      workerStatus: 'DISABLED',
      lastSchedulerRunAt: null,
      lastSchedulerDispatched: null,
      lastWorkerProcessedAt: null,
      lastWorkerSchedulingDelayMs: null,
      queueName: config.queueName,
      controlQueueName: config.controlQueueName,
      pendingJobs: 0,
      activeJobs: 0,
      delayedJobs: 0,
      failedJobs: 0,
      completedJobs: 0,
      registeredSchedulers: 0,
      checkedAt: now.toISOString(),
      issues: ['Monitoring is disabled (MONITORING_ENABLED=false).'],
    };
    process.stdout.write(`${JSON.stringify(disabled, null, 2)}\n`);
    return;
  }

  const redis = createRedisConnection(env.REDIS_URL);
  const probeQueue = new Queue(config.queueName, {
    connection: redis,
    prefix: config.bullmqPrefix,
  });
  const controlQueue = new Queue(config.controlQueueName, {
    connection: redis,
    prefix: config.bullmqPrefix,
  });

  try {
    const [counts, schedulers, rawSchedHb, rawWorkHb] = await Promise.all([
      probeQueue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed'),
      controlQueue.getJobSchedulers(),
      redis.get(keys.schedulerHeartbeat),
      redis.get(keys.workerHeartbeat),
    ]);

    const schedHb = parseHeartbeat(rawSchedHb);
    const workHb = parseHeartbeat(rawWorkHb);
    const issues: string[] = [];

    const maxSchedAgeMs = config.dispatchIntervalMs * 4;
    let schedulerStatus: MonitoringDiagnostics['schedulerStatus'] = 'MISSING';
    if (schedHb?.lastRunAt) {
      const age = now.getTime() - new Date(schedHb.lastRunAt).getTime();
      if (age <= maxSchedAgeMs) {
        schedulerStatus = 'HEALTHY';
      } else {
        schedulerStatus = 'STALE';
        issues.push(`Scheduler heartbeat is stale (${Math.round(age / 1000)}s old).`);
      }
    } else {
      issues.push('Scheduler heartbeat not found (is tracepilot-worker running?).');
    }

    let workerStatus: MonitoringDiagnostics['workerStatus'] = 'MISSING';
    if (workHb?.lastProcessedAt) {
      // Worker only updates lastProcessedAt when a job executes; stale if waiting/active jobs pile up.
      const age = now.getTime() - new Date(workHb.lastProcessedAt).getTime();
      if ((counts.waiting ?? 0) > 0 && age > maxSchedAgeMs * 2) {
        workerStatus = 'STALE';
        issues.push('Pending probe jobs exist while worker heartbeat is stale.');
      } else {
        workerStatus = 'HEALTHY';
      }
    } else if ((counts.waiting ?? 0) > 0 || (counts.active ?? 0) > 0) {
      workerStatus = 'MISSING';
      issues.push('Probe jobs are queued but no worker heartbeat has been recorded yet.');
    } else if (schedulerStatus === 'HEALTHY') {
      // Scheduler healthy and queue empty (no services due yet).
      workerStatus = 'HEALTHY';
    } else {
      issues.push('Worker heartbeat not found.');
    }

    if (schedulers.length === 0) {
      issues.push('No BullMQ Job Schedulers are registered on the control queue.');
    }

    const overallHealthy =
      schedulerStatus === 'HEALTHY' && workerStatus === 'HEALTHY' && schedulers.length > 0;

    const diagnostics: MonitoringDiagnostics = {
      enabled: true,
      status: overallHealthy ? 'HEALTHY' : 'DEGRADED',
      schedulerStatus,
      workerStatus,
      lastSchedulerRunAt: schedHb?.lastRunAt ?? null,
      lastSchedulerDispatched: schedHb?.dispatched ?? null,
      lastWorkerProcessedAt: workHb?.lastProcessedAt ?? null,
      lastWorkerSchedulingDelayMs: workHb?.lastSchedulingDelayMs ?? null,
      queueName: config.queueName,
      controlQueueName: config.controlQueueName,
      pendingJobs: counts.waiting ?? 0,
      activeJobs: counts.active ?? 0,
      delayedJobs: counts.delayed ?? 0,
      failedJobs: counts.failed ?? 0,
      completedJobs: counts.completed ?? 0,
      registeredSchedulers: schedulers.length,
      checkedAt: now.toISOString(),
      issues,
    };

    process.stdout.write(`${JSON.stringify(diagnostics, null, 2)}\n`);
    if (!overallHealthy) {
      process.exitCode = 1;
    }
  } finally {
    await Promise.allSettled([probeQueue.close(), controlQueue.close(), redis.quit()]);
  }
}

main().catch((err) => {
  process.stderr.write(
    `${JSON.stringify(
      {
        status: 'DEGRADED',
        error: err instanceof Error ? err.message : String(err),
      },
      null,
      2,
    )}\n`,
  );
  process.exit(1);
});
