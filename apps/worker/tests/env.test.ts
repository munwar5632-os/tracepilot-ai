import { describe, expect, it } from 'vitest';
import { parseWorkerEnv } from '../src/config/env.js';
import { smokeJobPayloadSchema } from '../src/queues/smoke.queue.js';

describe('Worker configuration and smoke payload validation', () => {
  it('parses valid worker env', () => {
    const env = parseWorkerEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5434/tracepilot_test',
      REDIS_URL: 'redis://127.0.0.1:6380',
      WORKER_CONCURRENCY_SMOKE: '3',
    });
    expect(env.WORKER_CONCURRENCY_SMOKE).toBe(3);
    expect(env.SMOKE_QUEUE_NAME).toBe('tracepilot-smoke');
    expect(env.EMAIL_QUEUE_NAME).toBe('tracepilot-email');
    expect(env.SMTP_PORT).toBe(1025);
  });

  it('rejects invalid REDIS_URL', () => {
    expect(() =>
      parseWorkerEnv({
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5434/tracepilot_test',
        REDIS_URL: 'http://localhost:6380',
      }),
    ).toThrow(/REDIS_URL/);
  });

  it('validates smoke job payload', () => {
    const ok = smokeJobPayloadSchema.safeParse({
      message: 'ping',
      requestedAt: new Date().toISOString(),
      correlationId: 'abc-123',
    });
    expect(ok.success).toBe(true);

    const bad = smokeJobPayloadSchema.safeParse({ message: '' });
    expect(bad.success).toBe(false);
  });
});
