import crypto from 'node:crypto';
import { Queue, QueueEvents } from 'bullmq';
import { getEnv } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createRedisConnection } from './config/redis.js';
import {
  SMOKE_DEFAULT_JOB_OPTIONS,
  SMOKE_JOB_NAME,
  type SmokeJobPayload,
  type SmokeJobResult,
} from './queues/smoke.queue.js';

async function runSmokeTest(): Promise<void> {
  const env = getEnv();
  const logger = createLogger(env);

  const queueConn = createRedisConnection(env.REDIS_URL);
  const eventsConn = createRedisConnection(env.REDIS_URL);

  const queue = new Queue<SmokeJobPayload, SmokeJobResult>(env.SMOKE_QUEUE_NAME, {
    connection: queueConn,
    prefix: env.BULLMQ_PREFIX,
    defaultJobOptions: SMOKE_DEFAULT_JOB_OPTIONS,
  });

  const queueEvents = new QueueEvents(env.SMOKE_QUEUE_NAME, {
    connection: eventsConn,
    prefix: env.BULLMQ_PREFIX,
  });

  const correlationId = crypto.randomUUID();
  const payload: SmokeJobPayload = {
    message: 'TracePilot Phase 1 smoke test',
    requestedAt: new Date().toISOString(),
    correlationId,
  };

  try {
    await queueEvents.waitUntilReady();
    const job = await queue.add(SMOKE_JOB_NAME, payload, {
      jobId: `smoke-${correlationId}`,
    });

    logger.info({ jobId: job.id, correlationId }, 'Smoke-test job enqueued; awaiting worker');
    const result = await job.waitUntilFinished(queueEvents, 15000);

    if (result.correlationId !== correlationId || result.processedBy !== 'tracepilot-worker') {
      throw new Error('Smoke-test result did not match expected payload');
    }

    process.stdout.write(
      `PASS: Worker processed job ${job.id} (correlationId=${result.correlationId}, processedAt=${result.processedAt})\n`,
    );
  } finally {
    await Promise.allSettled([
      queueEvents.close(),
      queue.close(),
      queueConn.quit(),
      eventsConn.quit(),
    ]);
  }
}

runSmokeTest().catch((err) => {
  process.stderr.write(
    `FAIL: Worker smoke test failed: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
});
