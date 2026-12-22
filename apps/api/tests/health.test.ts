import pino from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { livenessResponseSchema, readinessResponseSchema } from '@tracepilot/validation';
import { createApp } from '../src/app.js';
import type { HealthCheckProviders } from '../src/modules/health/health.service.js';

const testEnv = {
  NODE_ENV: 'test' as const,
  corsOriginsList: ['http://localhost:5174'],
  REQUEST_BODY_LIMIT: '1mb',
};

const silentLogger = pino({ level: 'silent' });

function makeHealthyProviders(overrides?: Partial<HealthCheckProviders>): HealthCheckProviders {
  return {
    checkDatabase: async () => ({
      postgresql: { status: 'up', required: true, latencyMs: 2 },
      pgvector: { status: 'up', required: true, latencyMs: 3, version: '0.8.0' },
    }),
    checkRedis: async () => ({ status: 'up', required: true, latencyMs: 1 }),
    checkAiService: async () => ({ status: 'up', required: false, latencyMs: 5 }),
    ...overrides,
  };
}

describe('API health endpoints', () => {
  it('returns 200 and valid schema for GET /healthz', async () => {
    const app = createApp({
      env: testEnv,
      logger: silentLogger,
      healthProviders: makeHealthyProviders(),
    });

    const res = await request(app).get('/healthz').expect(200);
    expect(res.headers['x-request-id']).toBeDefined();
    expect(livenessResponseSchema.safeParse(res.body).success).toBe(true);
    expect(res.body.service).toBe('tracepilot-api');
  });

  it('returns 200 on GET /readyz when all required dependencies are up', async () => {
    const app = createApp({
      env: testEnv,
      logger: silentLogger,
      healthProviders: makeHealthyProviders(),
    });

    const res = await request(app).get('/readyz').expect(200);
    expect(readinessResponseSchema.safeParse(res.body).success).toBe(true);
    expect(res.body.status).toBe('ok');
    expect(res.body.dependencies.pgvector.version).toBe('0.8.0');
  });

  it('returns 200 on GET /readyz when optional AI service is unavailable', async () => {
    const app = createApp({
      env: testEnv,
      logger: silentLogger,
      healthProviders: makeHealthyProviders({
        checkAiService: async () => ({
          status: 'unavailable',
          required: false,
          latencyMs: 100,
          message: 'FastAPI unreachable',
        }),
      }),
    });

    const res = await request(app).get('/readyz').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.dependencies.aiService.status).toBe('unavailable');
    expect(res.body.dependencies.aiService.required).toBe(false);
  });

  it('returns 503 on GET /readyz when PostgreSQL is unavailable', async () => {
    const app = createApp({
      env: testEnv,
      logger: silentLogger,
      healthProviders: makeHealthyProviders({
        checkDatabase: async () => ({
          postgresql: {
            status: 'down',
            required: true,
            latencyMs: 10,
            message: 'PostgreSQL unreachable',
          },
          pgvector: {
            status: 'unavailable',
            required: true,
            latencyMs: 0,
            message: 'Skipped because PostgreSQL is unavailable',
          },
        }),
      }),
    });

    const res = await request(app).get('/readyz').expect(503);
    expect(res.body.status).toBe('unavailable');
    expect(res.body.dependencies.postgresql.status).toBe('down');
  });

  it('returns 503 on GET /readyz when pgvector extension is missing', async () => {
    const app = createApp({
      env: testEnv,
      logger: silentLogger,
      healthProviders: makeHealthyProviders({
        checkDatabase: async () => ({
          postgresql: { status: 'up', required: true, latencyMs: 2 },
          pgvector: {
            status: 'down',
            required: true,
            latencyMs: 2,
            message: 'pgvector extension is not installed',
          },
        }),
      }),
    });

    const res = await request(app).get('/readyz').expect(503);
    expect(res.body.dependencies.pgvector.status).toBe('down');
  });

  it('returns 503 on GET /readyz when Redis is unavailable', async () => {
    const app = createApp({
      env: testEnv,
      logger: silentLogger,
      healthProviders: makeHealthyProviders({
        checkRedis: async () => ({
          status: 'down',
          required: true,
          latencyMs: 5,
          message: 'Redis unreachable',
        }),
      }),
    });

    const res = await request(app).get('/readyz').expect(503);
    expect(res.body.dependencies.redis.status).toBe('down');
  });

  it('exposes /api/v1/healthz and returns structured 404 for unknown routes', async () => {
    const app = createApp({
      env: testEnv,
      logger: silentLogger,
      healthProviders: makeHealthyProviders(),
    });

    await request(app).get('/api/v1/healthz').expect(200);
    const missing = await request(app).get('/does-not-exist').expect(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
    expect(missing.body.error.requestId).toBeDefined();
  });
});
