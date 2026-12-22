import { Redis } from 'ioredis';
import type { DependencyCheck } from '@tracepilot/shared-types';
import type { ApiEnv } from './env.js';
import { withTimeout } from '../utils/timeout.js';

export interface RedisClientWrapper {
  client: Redis;
  checkConnectivity: () => Promise<DependencyCheck>;
  close: () => Promise<void>;
}

export function createRedisClient(
  env: Pick<ApiEnv, 'REDIS_URL' | 'HEALTH_CHECK_TIMEOUT_MS'>,
): RedisClientWrapper {
  const client = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    connectTimeout: env.HEALTH_CHECK_TIMEOUT_MS,
    commandTimeout: env.HEALTH_CHECK_TIMEOUT_MS,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });

  // Prevent unhandled error event crashes during transient outages; callers inspect status.
  client.on('error', () => {
    // Handled explicitly in readiness checks and startup logs.
  });

  async function checkConnectivity(): Promise<DependencyCheck> {
    const start = performance.now();
    try {
      if (client.status === 'wait' || client.status === 'end' || client.status === 'close') {
        await withTimeout(client.connect(), env.HEALTH_CHECK_TIMEOUT_MS, 'Redis connect');
      }
      const pong = await withTimeout(client.ping(), env.HEALTH_CHECK_TIMEOUT_MS, 'Redis ping');
      const latencyMs = Math.round(performance.now() - start);
      if (pong === 'PONG') {
        return { status: 'up', required: true, latencyMs };
      }
      return {
        status: 'down',
        required: true,
        latencyMs,
        message: 'Unexpected Redis PING response',
      };
    } catch {
      return {
        status: 'down',
        required: true,
        latencyMs: Math.round(performance.now() - start),
        message: 'Redis unreachable',
      };
    }
  }

  async function close(): Promise<void> {
    if (client.status !== 'end') {
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    }
  }

  return { client, checkConnectivity, close };
}
