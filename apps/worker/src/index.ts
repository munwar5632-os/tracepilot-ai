import { Queue, Worker, type Job } from 'bullmq';
import pg from 'pg';
import type { EmailJobPayload } from '@tracepilot/validation';
import { getEnv } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createRedisConnection } from './config/redis.js';
import { createEmailProcessor, type EmailJobResult } from './processors/email.processor.js';
import {
  smokeJobPayloadSchema,
  type SmokeJobPayload,
  type SmokeJobResult,
} from './queues/smoke.queue.js';
import { createEmailOutboxRepository } from './repositories/email-outbox.repository.js';
import { createNodemailerTransport } from './services/email.service.js';
import { buildMonitoringConfig } from './monitoring/monitoring.config.js';
import {
  startMonitoringRuntime,
  type MonitoringRuntimeHandle,
} from './monitoring/monitoring.scheduler.js';

async function bootstrap(): Promise<void> {
  const env = getEnv();
  const logger = createLogger(env);
  const workerRedisConn = createRedisConnection(env.REDIS_URL);
  const emailQueueConn = createRedisConnection(env.REDIS_URL);
  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 5000,
    statement_timeout: 5000,
  });

  workerRedisConn.on('ready', () => {
    logger.info('Worker Redis connection ready');
  });
  workerRedisConn.on('error', (err) => {
    logger.warn({ err: err.message }, 'Worker Redis connection error');
  });

  const outboxRepository = createEmailOutboxRepository(pool);
  const emailTransport = createNodemailerTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    from: env.SMTP_FROM,
    user: env.SMTP_USER,
    password: env.SMTP_PASSWORD,
  });

  const emailQueue = new Queue<EmailJobPayload>(env.EMAIL_QUEUE_NAME, {
    connection: emailQueueConn,
    prefix: env.BULLMQ_PREFIX,
    defaultJobOptions: {
      attempts: env.EMAIL_JOB_ATTEMPTS,
      backoff: { type: 'exponential', delay: env.EMAIL_RETRY_DELAY_MS },
      removeOnComplete: { age: 3600, count: 200 },
      removeOnFail: { age: 86400, count: 200 },
    },
  });

  const smokeWorker = new Worker<SmokeJobPayload, SmokeJobResult>(
    env.SMOKE_QUEUE_NAME,
    async (job: Job<SmokeJobPayload, SmokeJobResult>) => {
      const payload = smokeJobPayloadSchema.parse(job.data);
      logger.info(
        {
          jobId: job.id,
          queue: env.SMOKE_QUEUE_NAME,
          correlationId: payload.correlationId,
          attempt: job.attemptsMade + 1,
        },
        'Processing smoke-test job',
      );
      return {
        processedBy: 'tracepilot-worker',
        correlationId: payload.correlationId,
        echo: payload.message,
        processedAt: new Date().toISOString(),
      };
    },
    {
      connection: workerRedisConn,
      prefix: env.BULLMQ_PREFIX,
      concurrency: env.WORKER_CONCURRENCY_SMOKE,
    },
  );

  const emailWorker = new Worker<EmailJobPayload, EmailJobResult>(
    env.EMAIL_QUEUE_NAME,
    createEmailProcessor({
      outboxRepository,
      emailTransport,
      logger,
      frontendUrl: env.FRONTEND_URL,
      verificationTtlMinutes: env.EMAIL_VERIFICATION_TTL_MINUTES,
      resetTtlMinutes: env.PASSWORD_RESET_TTL_MINUTES,
      maxAttempts: env.EMAIL_JOB_ATTEMPTS,
    }),
    {
      connection: workerRedisConn,
      prefix: env.BULLMQ_PREFIX,
      concurrency: env.WORKER_CONCURRENCY_EMAIL,
    },
  );

  smokeWorker.on('completed', (job, result) => {
    logger.info({ jobId: job.id, correlationId: result.correlationId }, 'Smoke-test job completed');
  });
  smokeWorker.on('failed', (job, err) => {
    logger.error(
      { jobId: job?.id, err: err.message, attemptsMade: job?.attemptsMade },
      'Smoke-test job failed',
    );
  });
  emailWorker.on('failed', (job, err) => {
    logger.error(
      { jobId: job?.id, err: err.message, attemptsMade: job?.attemptsMade },
      'Email job failed',
    );
  });

  // Durable outbox sweeper: recovers any PENDING email deliveries created during a Redis outage.
  let sweepInFlight = false;
  const sweepOutbox = async (): Promise<void> => {
    if (sweepInFlight) return;
    sweepInFlight = true;
    try {
      const pending = await outboxRepository.findPendingDeliveries(25, 3);
      for (const item of pending) {
        const jobId = `email-${item.id}`;
        const existing = await emailQueue.getJob(jobId);
        if (!existing) {
          await emailQueue.add(
            item.type,
            {
              deliveryId: item.id,
              type: item.type,
              correlationId: item.correlationId,
            },
            { jobId },
          );
          logger.info(
            { deliveryId: item.id, type: item.type },
            'Outbox sweeper re-enqueued pending email delivery',
          );
        }
      }
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Outbox sweeper pass failed',
      );
    } finally {
      sweepInFlight = false;
    }
  };

  const sweeperTimer = setInterval(() => {
    void sweepOutbox();
  }, env.EMAIL_OUTBOX_POLL_INTERVAL_MS);
  sweeperTimer.unref();

  const monitoringConfig = buildMonitoringConfig(env);
  let monitoringRuntime: MonitoringRuntimeHandle | null = null;
  if (monitoringConfig.enabled) {
    monitoringRuntime = await startMonitoringRuntime({
      pool,
      workerRedisConn,
      queueRedisConn: emailQueueConn,
      config: monitoringConfig,
      logger,
    });
  } else {
    logger.info('Background monitoring scheduler is disabled (MONITORING_ENABLED=false)');
  }

  logger.info(
    {
      smokeQueue: env.SMOKE_QUEUE_NAME,
      emailQueue: env.EMAIL_QUEUE_NAME,
      monitoringQueue: monitoringConfig.enabled ? monitoringConfig.queueName : 'disabled',
      smtpHost: env.SMTP_HOST,
      smtpPort: env.SMTP_PORT,
      prefix: env.BULLMQ_PREFIX,
    },
    'TracePilot Worker started (smoke + email + monitoring queues ready)',
  );

  let isShuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    clearInterval(sweeperTimer);
    logger.info({ signal }, 'Worker graceful shutdown initiated');

    const forceTimer = setTimeout(() => {
      logger.error('Worker shutdown timeout exceeded; forcing exit');
      process.exit(1);
    }, env.WORKER_SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    try {
      await Promise.allSettled([
        smokeWorker.close(),
        emailWorker.close(),
        emailQueue.close(),
        ...(monitoringRuntime ? [monitoringRuntime.close()] : []),
      ]);
      emailTransport.close();
      await Promise.allSettled([pool.end(), workerRedisConn.quit(), emailQueueConn.quit()]);
      logger.info('TracePilot Worker shut down cleanly');
      process.exit(0);
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Error during worker shutdown',
      );
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

bootstrap().catch((err) => {
  process.stderr.write(
    `Fatal worker startup error: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
});
