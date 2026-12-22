import { Queue, Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import type pg from 'pg';
import type { Logger } from 'pino';
import {
  DISPATCH_JOB_NAME,
  DISPATCH_SCHEDULER_ID,
  RETENTION_JOB_NAME,
  RETENTION_SCHEDULER_ID,
  type MonitoringWorkerConfig,
} from './monitoring.config.js';
import { createMonitoringDispatcher } from './monitoring.dispatcher.js';
import { runWorkerIncidentEvaluationPass } from './incident-evaluator.js';
import { createMonitoringProcessor } from './monitoring.processor.js';
import { createMonitoringRepository } from './monitoring.repository.js';
import type {
  MonitoringControlJobPayload,
  RetentionCleanupResult,
  ScheduledCheckJobPayload,
  ScheduledCheckResult,
} from './monitoring.types.js';

export interface RetentionCleanupRunnerDeps {
  repository: ReturnType<typeof createMonitoringRepository>;
  retentionDays: number;
  batchSize: number;
  logger: Logger;
  maxBatchesPerRun?: number;
  now?: () => Date;
}

export async function runRetentionCleanup(
  deps: RetentionCleanupRunnerDeps,
): Promise<RetentionCleanupResult> {
  if (!Number.isInteger(deps.retentionDays) || deps.retentionDays < 1 || deps.retentionDays > 365) {
    throw new Error(`Invalid MONITORING_RETENTION_DAYS: ${deps.retentionDays}`);
  }
  if (!Number.isInteger(deps.batchSize) || deps.batchSize < 1 || deps.batchSize > 5000) {
    throw new Error(`Invalid MONITORING_CLEANUP_BATCH_SIZE: ${deps.batchSize}`);
  }

  const now = deps.now ? deps.now() : new Date();
  const cutoff = new Date(now.getTime() - deps.retentionDays * 86_400_000);
  const maxBatches = deps.maxBatchesPerRun ?? 20;

  let deletedCount = 0;
  let batches = 0;

  for (let i = 0; i < maxBatches; i++) {
    const deleted = await deps.repository.deleteExpiredHealthChecks(cutoff, deps.batchSize);
    batches += 1;
    deletedCount += deleted;
    if (deleted < deps.batchSize) break;
  }

  if (deletedCount > 0) {
    deps.logger.info(
      { deletedCount, batches, retentionDays: deps.retentionDays, cutoff: cutoff.toISOString() },
      'Monitoring retention cleanup deleted expired health checks',
    );
  }

  // Also run bounded retention cleanup for expired structured logs (default 7 days).
  const rawLogRetention = Number(process.env.LOG_RETENTION_DAYS ?? 7);
  const logRetentionDays =
    Number.isInteger(rawLogRetention) && rawLogRetention >= 1 && rawLogRetention <= 365
      ? rawLogRetention
      : 7;
  const rawLogBatch = Number(process.env.LOG_CLEANUP_BATCH_SIZE ?? 500);
  const logBatchSize =
    Number.isInteger(rawLogBatch) && rawLogBatch >= 1 && rawLogBatch <= 5000 ? rawLogBatch : 500;
  const logCutoff = new Date(now.getTime() - logRetentionDays * 86_400_000);
  let deletedLogs = 0;
  for (let i = 0; i < maxBatches; i++) {
    const deleted = await deps.repository.deleteExpiredLogEntries(logCutoff, logBatchSize);
    deletedLogs += deleted;
    if (deleted < logBatchSize) break;
  }
  if (deletedLogs > 0) {
    deps.logger.info(
      { deletedLogs, retentionDays: logRetentionDays, cutoff: logCutoff.toISOString() },
      'Log retention cleanup deleted expired log entries',
    );
  }

  // Batched retention cleanup for expired application metric intervals (default 7 days).
  const rawMetricRetention = Number(process.env.METRIC_RETENTION_DAYS ?? logRetentionDays);
  const metricRetentionDays =
    Number.isInteger(rawMetricRetention) && rawMetricRetention >= 1 && rawMetricRetention <= 365
      ? rawMetricRetention
      : 7;
  const metricCutoff = new Date(now.getTime() - metricRetentionDays * 86_400_000);
  let deletedMetrics = 0;
  for (let i = 0; i < maxBatches; i++) {
    const deleted = await deps.repository.deleteExpiredMetricIntervals(metricCutoff, logBatchSize);
    deletedMetrics += deleted;
    if (deleted < logBatchSize) break;
  }
  if (deletedMetrics > 0) {
    deps.logger.info(
      { deletedMetrics, retentionDays: metricRetentionDays, cutoff: metricCutoff.toISOString() },
      'Metrics retention cleanup deleted expired metric intervals',
    );
  }

  return {
    deletedCount,
    batches,
    cutoffIso: cutoff.toISOString(),
  };
}

export interface MonitoringRuntimeDeps {
  pool: pg.Pool;
  workerRedisConn: Redis;
  queueRedisConn: Redis;
  config: MonitoringWorkerConfig;
  logger: Logger;
}

export interface MonitoringRuntimeHandle {
  probeQueue: Queue<ScheduledCheckJobPayload>;
  controlQueue: Queue<MonitoringControlJobPayload>;
  probeWorker: Worker<ScheduledCheckJobPayload, ScheduledCheckResult>;
  controlWorker: Worker<MonitoringControlJobPayload>;
  runDispatchPass: () => Promise<unknown>;
  runCleanupPass: () => Promise<RetentionCleanupResult>;
  close: () => Promise<void>;
}

export async function startMonitoringRuntime(
  deps: MonitoringRuntimeDeps,
): Promise<MonitoringRuntimeHandle> {
  const { pool, workerRedisConn, queueRedisConn, config, logger } = deps;
  const repository = createMonitoringRepository(pool);

  const probeQueue = new Queue<ScheduledCheckJobPayload>(config.queueName, {
    connection: queueRedisConn,
    prefix: config.bullmqPrefix,
    defaultJobOptions: {
      attempts: config.jobAttempts,
      backoff: { type: 'exponential', delay: config.jobRetryDelayMs },
      removeOnComplete: { age: 3600, count: 500 },
      removeOnFail: { age: 86400, count: 500 },
    },
  });

  const controlQueue = new Queue<MonitoringControlJobPayload>(config.controlQueueName, {
    connection: queueRedisConn,
    prefix: config.bullmqPrefix,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: { age: 300, count: 50 },
      removeOnFail: { age: 3600, count: 100 },
    },
  });

  const runDispatchPass = createMonitoringDispatcher({
    repository,
    probeQueue,
    redis: queueRedisConn,
    config,
    logger,
  });

  const runCleanupPass = () =>
    runRetentionCleanup({
      repository,
      retentionDays: config.retentionDays,
      batchSize: config.cleanupBatchSize,
      logger,
    });

  const probeProcessor = createMonitoringProcessor({
    repository,
    redis: queueRedisConn,
    config,
    logger,
  });

  const probeWorker = new Worker<ScheduledCheckJobPayload, ScheduledCheckResult>(
    config.queueName,
    probeProcessor,
    {
      connection: workerRedisConn,
      prefix: config.bullmqPrefix,
      concurrency: config.workerConcurrency,
    },
  );

  const controlWorker = new Worker<MonitoringControlJobPayload>(
    config.controlQueueName,
    async (job: Job<MonitoringControlJobPayload>) => {
      if (job.name === DISPATCH_JOB_NAME) {
        const dispatchResult = await runDispatchPass();
        await runWorkerIncidentEvaluationPass(pool, logger, new Date(), queueRedisConn);
        return dispatchResult;
      }
      if (job.name === RETENTION_JOB_NAME) {
        return runCleanupPass();
      }
      logger.warn({ jobName: job.name, jobId: job.id }, 'Unknown monitoring control job');
      return null;
    },
    {
      connection: workerRedisConn,
      prefix: config.bullmqPrefix,
      concurrency: 1,
    },
  );

  probeWorker.on('failed', (job, err) => {
    logger.error(
      { jobId: job?.id, err: err.message, attemptsMade: job?.attemptsMade },
      'Scheduled health check job failed',
    );
  });

  controlWorker.on('failed', (job, err) => {
    logger.error(
      { jobId: job?.id, jobName: job?.name, err: err.message },
      'Monitoring control job failed',
    );
  });

  // Register idempotent BullMQ Job Schedulers (safe across restarts & multiple worker replicas).
  await controlQueue.upsertJobScheduler(
    DISPATCH_SCHEDULER_ID,
    { every: config.dispatchIntervalMs },
    { name: DISPATCH_JOB_NAME, data: { triggeredAt: new Date().toISOString() } },
  );

  await controlQueue.upsertJobScheduler(
    RETENTION_SCHEDULER_ID,
    { every: config.retentionIntervalMs },
    { name: RETENTION_JOB_NAME, data: { triggeredAt: new Date().toISOString() } },
  );

  logger.info(
    {
      queueName: config.queueName,
      controlQueueName: config.controlQueueName,
      dispatchIntervalMs: config.dispatchIntervalMs,
      workerConcurrency: config.workerConcurrency,
      batchSize: config.batchSize,
      retentionDays: config.retentionDays,
      prefix: config.bullmqPrefix,
    },
    'Monitoring scheduler and worker initialized',
  );

  return {
    probeQueue,
    controlQueue,
    probeWorker,
    controlWorker,
    runDispatchPass,
    runCleanupPass,
    async close() {
      await Promise.allSettled([
        probeWorker.close(),
        controlWorker.close(),
        probeQueue.close(),
        controlQueue.close(),
      ]);
    },
  };
}
