import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Redis } from 'ioredis';
import { RateLimitError, ServiceUnavailableError } from '../lib/errors.js';

// Atomic fixed-window counter: increments key, sets TTL on creation, returns [count, pttlMs].
const ATOMIC_INCR_WITH_TTL_SCRIPT = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("PTTL", KEYS[1])
return {current, ttl}
`;

export interface RateLimitConfig {
  max: number;
  windowSec: number;
  prefix: string;
  pepper?: string;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfterSeconds: number;
}

export interface RedisCounterStore {
  increment: (key: string, windowSec: number) => Promise<{ count: number; ttlMs: number }>;
  get: (key: string) => Promise<{ count: number; ttlMs: number }>;
  del: (key: string) => Promise<void>;
}

/**
 * Wraps an ioredis client with atomic Lua-backed fixed-window counter operations.
 * Throws ServiceUnavailableError (fail-closed) when Redis is unreachable.
 */
export function createRedisCounterStore(client: Redis): RedisCounterStore {
  async function ensureConnected(): Promise<void> {
    if (client.status === 'wait' || client.status === 'end' || client.status === 'close') {
      await client.connect();
    }
  }

  return {
    async increment(key: string, windowSec: number) {
      try {
        await ensureConnected();
        const raw = (await client.eval(ATOMIC_INCR_WITH_TTL_SCRIPT, 1, key, String(windowSec))) as [
          number | string,
          number | string,
        ];
        return {
          count: Number(raw[0]),
          ttlMs: Math.max(0, Number(raw[1])),
        };
      } catch {
        throw new ServiceUnavailableError('Rate limiting service is temporarily unavailable.');
      }
    },

    async get(key: string) {
      try {
        await ensureConnected();
        const pipeline = client.pipeline();
        pipeline.get(key);
        pipeline.pttl(key);
        const results = await pipeline.exec();
        const rawCount = results?.[0]?.[1];
        const rawTtl = results?.[1]?.[1];
        return {
          count: rawCount ? Number(rawCount) : 0,
          ttlMs: rawTtl ? Math.max(0, Number(rawTtl)) : 0,
        };
      } catch {
        throw new ServiceUnavailableError('Rate limiting service is temporarily unavailable.');
      }
    },

    async del(key: string) {
      try {
        await ensureConnected();
        await client.del(key);
      } catch {
        // Best-effort cleanup on successful auth must not mask valid credential verification.
      }
    },
  };
}

/**
 * Produces a privacy-preserving opaque digest for cache keys so raw IP addresses
 * or email addresses are never stored in Redis keys.
 */
export function hashRateLimitIdentifier(value: string, pepper?: string): string {
  const normalized = value.trim().toLowerCase();
  if (pepper && pepper.length > 0) {
    return crypto.createHmac('sha256', pepper).update(normalized).digest('hex');
  }
  return crypto.createHash('sha256').update(`tracepilot-rl-v1:${normalized}`).digest('hex');
}

function resolveClientIp(req: Request): string {
  // Relies on Express req.ip (respects TRUST_PROXY=false; does NOT blindly trust X-Forwarded-For).
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function createIpRateLimiter(
  store: RedisCounterStore,
  namespace: string,
  config: RateLimitConfig,
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const ipDigest = hashRateLimitIdentifier(resolveClientIp(req), config.pepper);
      const key = `${config.prefix}:${namespace}:ip:${ipDigest}`;
      const { count, ttlMs } = await store.increment(key, config.windowSec);

      if (count > config.max) {
        const retryAfter = ttlMs > 0 ? Math.ceil(ttlMs / 1000) : config.windowSec;
        next(new RateLimitError(retryAfter));
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

export interface AccountFailureLimiter {
  assertNotLimited: (normalizedEmail: string) => Promise<void>;
  recordFailure: (normalizedEmail: string) => Promise<RateLimitResult>;
  reset: (normalizedEmail: string) => Promise<void>;
}

export function createAccountFailureLimiter(
  store: RedisCounterStore,
  config: RateLimitConfig,
): AccountFailureLimiter {
  function buildKey(normalizedEmail: string): string {
    const emailDigest = hashRateLimitIdentifier(normalizedEmail, config.pepper);
    return `${config.prefix}:login:acct:${emailDigest}`;
  }

  return {
    async assertNotLimited(normalizedEmail: string): Promise<void> {
      const key = buildKey(normalizedEmail);
      const { count, ttlMs } = await store.get(key);
      if (count >= config.max) {
        const retryAfter = ttlMs > 0 ? Math.ceil(ttlMs / 1000) : config.windowSec;
        throw new RateLimitError(retryAfter);
      }
    },

    async recordFailure(normalizedEmail: string): Promise<RateLimitResult> {
      const key = buildKey(normalizedEmail);
      const { count, ttlMs } = await store.increment(key, config.windowSec);
      const retryAfterSeconds = ttlMs > 0 ? Math.ceil(ttlMs / 1000) : config.windowSec;
      return {
        allowed: count < config.max,
        count,
        retryAfterSeconds,
      };
    },

    async reset(normalizedEmail: string): Promise<void> {
      await store.del(buildKey(normalizedEmail));
    },
  };
}

export interface AccountActionLimiterConfig extends RateLimitConfig {
  cooldownSec?: number;
}

/**
 * Enforces both a per-account fixed-window cap and an optional short cooldown
 * between email delivery requests (resend verification / forgot password).
 * Raw email addresses are never stored in Redis keys.
 */
export function createAccountActionLimiter(
  store: RedisCounterStore,
  namespace: string,
  config: AccountActionLimiterConfig,
) {
  return {
    async enforce(normalizedEmail: string): Promise<void> {
      const emailDigest = hashRateLimitIdentifier(normalizedEmail, config.pepper);

      const windowKey = `${config.prefix}:${namespace}:acct:${emailDigest}`;
      const { count, ttlMs } = await store.increment(windowKey, config.windowSec);
      if (count > config.max) {
        const retryAfter = ttlMs > 0 ? Math.ceil(ttlMs / 1000) : config.windowSec;
        throw new RateLimitError(retryAfter);
      }

      if (config.cooldownSec && config.cooldownSec > 0) {
        const cooldownKey = `${config.prefix}:${namespace}:cd:${emailDigest}`;
        const cooldown = await store.increment(cooldownKey, config.cooldownSec);
        if (cooldown.count > 1) {
          const retryAfter =
            cooldown.ttlMs > 0 ? Math.ceil(cooldown.ttlMs / 1000) : config.cooldownSec;
          throw new RateLimitError(retryAfter);
        }
      }
    },
  };
}
