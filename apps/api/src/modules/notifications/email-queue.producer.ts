import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { EmailJobPayload } from '@tracepilot/validation';

export interface EmailQueueProducer {
  enqueue: (payload: EmailJobPayload) => Promise<void>;
  close: () => Promise<void>;
}

export interface EmailQueueConfig {
  redisUrl: string;
  queueName: string;
  prefix: string;
  attempts: number;
  retryDelayMs: number;
}

/**
 * BullMQ producer that enqueues ONLY minimal delivery references (deliveryId, type, correlationId).
 * Never stores raw tokens, passwords, or email content in Redis.
 *
 * Outbox guarantee: if enqueue fails because Redis is temporarily down, the error is logged
 * and swallowed so the caller's committed DB transaction stays intact; the worker's
 * durable outbox sweeper picks up the PENDING row automatically once Redis recovers.
 */
export function createEmailQueueProducer(
  config: EmailQueueConfig,
  logger: Logger,
): EmailQueueProducer {
  const connection = new Redis(config.redisUrl, {
    maxRetriesPerRequest: 1,
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 2000,
    commandTimeout: 2000,
    retryStrategy: () => null,
  });

  connection.on('error', () => {
    // Logged explicitly when enqueue fails; prevents unhandled error events.
  });

  const queue = new Queue<EmailJobPayload>(config.queueName, {
    connection,
    prefix: config.prefix,
    defaultJobOptions: {
      attempts: config.attempts,
      backoff: { type: 'exponential', delay: config.retryDelayMs },
      removeOnComplete: { age: 3600, count: 200 },
      removeOnFail: { age: 86400, count: 200 },
    },
  });

  async function enqueue(payload: EmailJobPayload): Promise<void> {
    try {
      if (
        connection.status === 'wait' ||
        connection.status === 'close' ||
        connection.status === 'end'
      ) {
        await connection.connect();
      }
      await queue.add(payload.type, payload, {
        jobId: `email-${payload.deliveryId}`,
      });
    } catch (err) {
      logger.warn(
        {
          deliveryId: payload.deliveryId,
          type: payload.type,
          correlationId: payload.correlationId,
          errName: err instanceof Error ? err.name : 'QueueUnavailable',
        },
        'Failed to enqueue email delivery immediately; durable outbox sweeper will retry',
      );
    }
  }

  async function close(): Promise<void> {
    await queue.close();
    if (connection.status !== 'end') {
      try {
        await connection.quit();
      } catch {
        connection.disconnect();
      }
    }
  }

  return { enqueue, close };
}
