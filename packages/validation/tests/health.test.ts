import { describe, expect, it } from 'vitest';
import {
  envBooleanSchema,
  envPortSchema,
  livenessResponseSchema,
  readinessResponseSchema,
} from '../src/index.js';

describe('@tracepilot/validation health schemas', () => {
  it('validates a valid liveness payload', () => {
    const result = livenessResponseSchema.safeParse({
      service: 'tracepilot-api',
      status: 'ok',
      environment: 'development',
      timestamp: new Date().toISOString(),
      uptimeSeconds: 12.4,
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid liveness status', () => {
    const result = livenessResponseSchema.safeParse({
      service: 'tracepilot-api',
      status: 'down',
      environment: 'development',
      timestamp: new Date().toISOString(),
      uptimeSeconds: 1,
    });
    expect(result.success).toBe(false);
  });

  it('validates a full readiness payload with optional degraded AI service', () => {
    const result = readinessResponseSchema.safeParse({
      service: 'tracepilot-api',
      status: 'ok',
      environment: 'development',
      timestamp: new Date().toISOString(),
      uptimeSeconds: 45,
      dependencies: {
        postgresql: { status: 'up', required: true, latencyMs: 3 },
        pgvector: { status: 'up', required: true, latencyMs: 4, version: '0.8.0' },
        redis: { status: 'up', required: true, latencyMs: 1 },
        aiService: {
          status: 'unavailable',
          required: false,
          latencyMs: 50,
          message: 'AI service unreachable',
        },
      },
    });
    expect(result.success).toBe(true);
  });

  it('parses env booleans and ports', () => {
    expect(envBooleanSchema.parse('true')).toBe(true);
    expect(envBooleanSchema.parse('0')).toBe(false);
    expect(envPortSchema.parse('4100')).toBe(4100);
    expect(() => envPortSchema.parse('70000')).toThrow();
  });
});
