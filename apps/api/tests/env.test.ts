import { describe, expect, it } from 'vitest';
import { parseApiEnv } from '../src/config/env.js';

describe('API env validation', () => {
  const validSecret = 'a-dedicated-test-jwt-secret-with-more-than-32-chars';
  const validEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    API_PORT: '4100',
    API_HOST: '127.0.0.1',
    DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5434/tracepilot_dev',
    REDIS_URL: 'redis://127.0.0.1:6380',
    CORS_ORIGINS: 'http://localhost:5174, http://127.0.0.1:5174',
    AI_SERVICE_ENABLED: 'true',
    AI_SERVICE_URL: 'http://127.0.0.1:8100',
    JWT_ACCESS_SECRET: validSecret,
    AUTH_RATE_LIMIT_KEY_PEPPER: 'a-separate-rate-limit-pepper-with-32-plus-chars',
  };

  it('parses valid environment config', () => {
    const env = parseApiEnv(validEnv);
    expect(env.API_PORT).toBe(4100);
    expect(env.corsOriginsList).toEqual(['http://localhost:5174', 'http://127.0.0.1:5174']);
    expect(env.AI_SERVICE_ENABLED).toBe(true);
    expect(env.JWT_ACCESS_TTL_SECONDS).toBe(900);
    expect(env.COOKIE_SAME_SITE).toBe('lax');
  });

  it('fails when DATABASE_URL is missing or invalid scheme', () => {
    expect(() => parseApiEnv({ ...validEnv, DATABASE_URL: '' })).toThrow(
      /Invalid API environment configuration/,
    );
    expect(() => parseApiEnv({ ...validEnv, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('fails when REDIS_URL has invalid scheme', () => {
    expect(() => parseApiEnv({ ...validEnv, REDIS_URL: 'http://127.0.0.1:6380' })).toThrow(
      /REDIS_URL/,
    );
  });

  it('fails when API_PORT is out of range', () => {
    expect(() => parseApiEnv({ ...validEnv, API_PORT: '99999' })).toThrow(/API_PORT/);
  });

  it('rejects missing, short, placeholder, or reused JWT_ACCESS_SECRET', () => {
    expect(() => parseApiEnv({ ...validEnv, JWT_ACCESS_SECRET: undefined })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
    expect(() => parseApiEnv({ ...validEnv, JWT_ACCESS_SECRET: 'too-short' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
    expect(() =>
      parseApiEnv({
        ...validEnv,
        JWT_ACCESS_SECRET: 'replace-with-dedicated-32-byte-random-access-secret',
      }),
    ).toThrow(/placeholder/);
    expect(() =>
      parseApiEnv({
        ...validEnv,
        JWT_ACCESS_SECRET: validEnv.AUTH_RATE_LIMIT_KEY_PEPPER,
      }),
    ).toThrow(/AUTH_RATE_LIMIT_KEY_PEPPER/);
    expect(() =>
      parseApiEnv({
        ...validEnv,
        JWT_ACCESS_SECRET: validEnv.DATABASE_URL,
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('enforces COOKIE_SECURE=true in production and when SameSite=none', () => {
    expect(() =>
      parseApiEnv({ ...validEnv, NODE_ENV: 'production', COOKIE_SECURE: 'false' }),
    ).toThrow(/COOKIE_SECURE/);
    expect(() =>
      parseApiEnv({ ...validEnv, COOKIE_SAME_SITE: 'none', COOKIE_SECURE: 'false' }),
    ).toThrow(/COOKIE_SECURE/);
    expect(
      parseApiEnv({ ...validEnv, NODE_ENV: 'production', COOKIE_SECURE: 'true' }).COOKIE_SECURE,
    ).toBe(true);
  });
});
