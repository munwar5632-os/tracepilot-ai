import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Redis } from 'ioredis';
import pg from 'pg';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createJwtService } from '../../src/lib/jwt.js';
import { OWASP_ARGON2_DEFAULTS, verifyPassword } from '../../src/lib/password.js';
import { createPrismaClient, type PrismaClient } from '../../src/lib/prisma.js';
import { createAuthenticateMiddleware } from '../../src/middleware/authenticate.js';
import { createCsrfProtection } from '../../src/middleware/csrf-protection.js';
import {
  createAccountFailureLimiter,
  createIpRateLimiter,
  createRedisCounterStore,
  type RedisCounterStore,
} from '../../src/middleware/rate-limit.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { AUDIT_ACTIONS, createAuditService } from '../../src/modules/audit/audit.service.js';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createEmailDeliveryRepository } from '../../src/modules/notifications/email-delivery.repository.js';
import { createSessionRepository } from '../../src/modules/sessions/session.repository.js';
import { createSessionService } from '../../src/modules/sessions/session.service.js';
import { createUserRepository } from '../../src/modules/users/user.repository.js';
import { createWorkspaceRepository } from '../../src/modules/workspaces/workspace.repository.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootEnvPath = path.resolve(__dirname, '../../../../.env');

dotenv.config({ path: rootEnvPath });

function resolveTestDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  if (explicit) return explicit;
  const devUrl = process.env.DATABASE_URL;
  if (!devUrl) throw new Error('DATABASE_URL or TEST_DATABASE_URL required');
  const url = new URL(devUrl);
  url.pathname = '/tracepilot_test';
  return url.toString();
}

function assertSafeTestDatabase(databaseUrl: string): void {
  const url = new URL(databaseUrl);
  const db = url.pathname.replace(/^\//, '');
  const port = url.port || '5432';
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error(`Unsafe test DB host: ${url.hostname}`);
  }
  if (!db.startsWith('tracepilot_') || !db.endsWith('_test')) {
    throw new Error(`Unsafe test DB name: ${db}`);
  }
  if (port === '5432' || port === '5433') {
    throw new Error(`Refusing reserved port: ${port}`);
  }
}

const silentLogger = pino({ level: 'silent' });
const testEnv = {
  NODE_ENV: 'test' as const,
  corsOriginsList: ['http://127.0.0.1:5174', 'http://localhost:5174'],
  REQUEST_BODY_LIMIT: '1mb',
};

const VALID_PASSWORD = 'Example-Strong-Passphrase-2026!';
const CSRF_HEADER = 'x-tracepilot-csrf';
const TEST_JWT_SECRET = 'integration-test-jwt-secret-key-at-least-32-chars!';

describe('Auth Registration & Login Integration Tests (Real PostgreSQL + Real Redis)', () => {
  const testDatabaseUrl = resolveTestDatabaseUrl();
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6380';
  const testPrefix = `tracepilot:test:auth:${crypto.randomUUID().slice(0, 8)}`;
  const testPepper = crypto.randomBytes(32).toString('hex');

  let pool: pg.Pool;
  let prisma: PrismaClient;
  let redis: Redis;

  async function clearTestRedisKeys(): Promise<void> {
    let cursor = '0';
    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', `${testPrefix}*`, 'COUNT', 100);
      cursor = nextCursor;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== '0');
  }

  function buildApp(opts?: {
    registerMax?: number;
    registerWindowSec?: number;
    loginIpMax?: number;
    loginIpWindowSec?: number;
    loginAcctMax?: number;
    loginAcctWindowSec?: number;
    storeOverride?: RedisCounterStore;
    slugGenerator?: (fullName: string, attempt: number) => string;
    workspaceRepoOverride?: ReturnType<typeof createWorkspaceRepository>;
    authRepoOverride?: ReturnType<typeof createAuthRepository>;
    cookieSecure?: boolean;
  }) {
    const store = opts?.storeOverride ?? createRedisCounterStore(redis);
    const cookieConfig = {
      cookieName: 'tp_refresh',
      secure: opts?.cookieSecure ?? false,
      sameSite: 'lax' as const,
    };
    const jwtService = createJwtService({
      secret: TEST_JWT_SECRET,
      issuer: 'tracepilot-api',
      audience: 'tracepilot-web',
      ttlSeconds: 900,
    });
    const auditService = createAuditService(createAuditRepository());
    const sessionRepository = createSessionRepository({ prisma, auditService });
    const sessionService = createSessionService(sessionRepository);
    const authRepository =
      opts?.authRepoOverride ??
      createAuthRepository({
        prisma,
        userRepository: createUserRepository(),
        workspaceRepository: opts?.workspaceRepoOverride ?? createWorkspaceRepository(),
        sessionRepository,
        emailDeliveryRepository: createEmailDeliveryRepository(),
        auditService,
      });

    const authService = createAuthService({
      authRepository,
      sessionRepository,
      sessionService,
      jwtService,
      accountFailureLimiter: createAccountFailureLimiter(store, {
        max: opts?.loginAcctMax ?? 5,
        windowSec: opts?.loginAcctWindowSec ?? 900,
        prefix: testPrefix,
        pepper: testPepper,
      }),
      logger: silentLogger,
      passwordOptions: OWASP_ARGON2_DEFAULTS,
      refreshTokenTtlSeconds: 604800,
      sessionAbsoluteTtlSeconds: 604800,
      verificationTtlMinutes: 1440,
      emailQueueProducer: { enqueue: async () => {}, close: async () => {} },
      slugGenerator: opts?.slugGenerator,
    });

    return createApp({
      env: testEnv,
      logger: silentLogger,
      healthProviders: {
        checkDatabase: async () => ({
          postgresql: { status: 'up', required: true, latencyMs: 1 },
          pgvector: { status: 'up', required: true, latencyMs: 1, version: '0.8.6' },
        }),
        checkRedis: async () => ({ status: 'up', required: true, latencyMs: 1 }),
        checkAiService: async () => ({ status: 'up', required: false, latencyMs: 1 }),
      },
      csrfHeaderName: CSRF_HEADER,
      authRouter: createAuthRouter({
        authService,
        cookieConfig,
        registerRateLimiter: createIpRateLimiter(store, 'register', {
          max: opts?.registerMax ?? 50,
          windowSec: opts?.registerWindowSec ?? 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        loginRateLimiter: createIpRateLimiter(store, 'login', {
          max: opts?.loginIpMax ?? 50,
          windowSec: opts?.loginIpWindowSec ?? 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        refreshRateLimiter: createIpRateLimiter(store, 'refresh', {
          max: 50,
          windowSec: 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        sessionRateLimiter: createIpRateLimiter(store, 'sessions', {
          max: 50,
          windowSec: 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        csrfProtection: createCsrfProtection({
          allowedOrigins: testEnv.corsOriginsList,
          headerName: CSRF_HEADER,
        }),
        authenticate: createAuthenticateMiddleware({ jwtService, sessionRepository }),
      }),
    });
  }

  beforeAll(async () => {
    assertSafeTestDatabase(testDatabaseUrl);
    pool = new pg.Pool({ connectionString: testDatabaseUrl, max: 6 });
    prisma = createPrismaClient(pool, 'test');
    redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
    expect(await redis.ping()).toBe('PONG');
  });

  beforeEach(async () => {
    await pool.query(`
      TRUNCATE TABLE
        audit_logs,
        password_reset_tokens,
        email_verification_tokens,
        refresh_tokens,
        sessions,
        environments,
        projects,
        workspace_members,
        workspaces,
        users
      RESTART IDENTITY CASCADE;
    `);
    await clearTestRedisKeys();
  });

  afterAll(async () => {
    await clearTestRedisKeys();
    await redis.quit();
    await prisma.$disconnect();
    await pool.end();
  });

  it('registers user atomically with Argon2id hash, personal workspace, ADMIN role, and audit logs', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        fullName: '  Jordan Patel  ',
        email: '  Jordan@Example.COM  ',
        password: VALID_PASSWORD,
      })
      .expect(202);

    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('Registration request received.');
    expect(res.body.requestId).toBeDefined();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    expect(JSON.stringify(res.body)).not.toContain('$argon2id$');

    const user = await prisma.user.findUnique({ where: { emailNormalized: 'jordan@example.com' } });
    expect(user?.fullName).toBe('Jordan Patel');
    expect(user?.emailVerifiedAt).toBeNull();
    expect(await verifyPassword(user!.passwordHash, VALID_PASSWORD)).toBe(true);

    const workspaces = await prisma.workspace.findMany({ where: { createdById: user!.id } });
    expect(workspaces).toHaveLength(1);
    const membership = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: workspaces[0]!.id, userId: user!.id } },
    });
    expect(membership?.role).toBe('ADMIN');

    const audits = await prisma.auditLog.findMany({ where: { actorUserId: user!.id } });
    expect(audits.map((a) => a.action).sort()).toEqual([
      AUDIT_ACTIONS.AUTH_EMAIL_VERIFICATION_REQUESTED,
      AUDIT_ACTIONS.AUTH_REGISTERED,
      AUDIT_ACTIONS.WORKSPACE_CREATED,
      AUDIT_ACTIONS.WORKSPACE_MEMBER_ADDED,
    ]);
  });

  it('returns equivalent generic 202 for duplicate and case-insensitive duplicate registration', async () => {
    const app = buildApp();
    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Alice Test', email: 'Alice@Example.com', password: VALID_PASSWORD })
      .expect(202);
    const dup = await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Alice Clone', email: 'alice@example.com', password: VALID_PASSWORD })
      .expect(202);
    expect(dup.body.message).toBe('Registration request received.');
    expect(await prisma.user.count()).toBe(1);
  });

  it('rejects invalid input and sensitive field injection on register', async () => {
    const app = buildApp();
    for (const payload of [
      { fullName: 'Valid User', email: 'bad-email', password: VALID_PASSWORD },
      { fullName: 'X', email: 'valid@example.com', password: VALID_PASSWORD },
      { fullName: 'Valid User', email: 'valid@example.com', password: 'short-password' },
      { email: 'valid@example.com', password: VALID_PASSWORD },
      {
        fullName: 'Valid User',
        email: 'valid@example.com',
        password: VALID_PASSWORD,
        role: 'ADMIN',
      },
      {
        fullName: 'Valid User',
        email: 'valid@example.com',
        password: VALID_PASSWORD,
        isAdmin: true,
      },
    ]) {
      await request(app).post('/api/v1/auth/register').send(payload).expect(400);
    }
  });

  it('retries cleanly on workspace slug collision and rolls back on workspace failure', async () => {
    await prisma.workspace.create({ data: { name: 'Taken', slug: 'colliding-slug' } });
    let calls = 0;
    const retryApp = buildApp({
      slugGenerator: () => {
        calls += 1;
        return calls === 1 ? 'colliding-slug' : `unique-slug-${calls}`;
      },
    });
    await request(retryApp)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Retry User', email: 'retry@example.com', password: VALID_PASSWORD })
      .expect(202);
    expect(calls).toBe(2);

    const failingRepo: ReturnType<typeof createWorkspaceRepository> = {
      ...createWorkspaceRepository(),
      createWorkspace: vi.fn().mockRejectedValue(new Error('Simulated failure')),
    };
    const rollbackApp = buildApp({ workspaceRepoOverride: failingRepo });
    await request(rollbackApp)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Rollback', email: 'rb@example.com', password: VALID_PASSWORD })
      .expect(500);
    expect(await prisma.user.count({ where: { emailNormalized: 'rb@example.com' } })).toBe(0);
  });

  it('concurrent duplicate registrations create exactly one user and one workspace', async () => {
    const app = buildApp();
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/auth/register')
        .send({ fullName: 'Race User', email: 'race@example.com', password: VALID_PASSWORD }),
      request(app)
        .post('/api/v1/auth/register')
        .send({ fullName: 'Race User', email: 'RACE@example.com', password: VALID_PASSWORD }),
    ]);
    expect(r1.status).toBe(202);
    expect(r2.status).toBe(202);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.workspace.count()).toBe(1);
  });

  it('issues JWT access token + HttpOnly refresh cookie on login, persists digest only, and updates lastLoginAt', async () => {
    const app = buildApp();
    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Login User', email: 'login@example.com', password: VALID_PASSWORD })
      .expect(202);

    const res = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .send({ email: 'LOGIN@example.com', password: VALID_PASSWORD })
      .expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('Login successful.');
    expect(res.body.data.authenticatedSession).toBe(true);
    expect(res.body.data.tokenType).toBe('Bearer');
    expect(res.body.data.expiresIn).toBe(900);
    expect(typeof res.body.data.accessToken).toBe('string');
    expect(JSON.stringify(res.body)).not.toContain('refreshToken');
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');

    const cookies = res.headers['set-cookie'] as unknown as string[];
    expect(cookies?.length).toBe(1);
    const cookieStr = cookies[0]!;
    expect(cookieStr).toContain('tp_refresh=');
    expect(cookieStr).toContain('HttpOnly');
    expect(cookieStr).toContain('Path=/api/v1/auth');
    expect(cookieStr).toContain('SameSite=Lax');

    const rawRefresh = decodeURIComponent(cookieStr.split(';')[0]!.split('=')[1]!);
    expect(JSON.stringify(res.body)).not.toContain(rawRefresh);

    const user = await prisma.user.findUnique({ where: { emailNormalized: 'login@example.com' } });
    expect(user?.lastLoginAt).not.toBeNull();
    expect(await prisma.session.count({ where: { userId: user!.id } })).toBe(1);
    const tokenRow = await prisma.refreshToken.findFirst();
    expect(tokenRow?.tokenHash).not.toBe(rawRefresh);
    expect(tokenRow?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('returns identical generic 401 across failure modes and creates no session', async () => {
    const app = buildApp();
    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Active User', email: 'active@example.com', password: VALID_PASSWORD })
      .expect(202);
    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Susp User', email: 'suspended@example.com', password: VALID_PASSWORD })
      .expect(202);
    await prisma.user.update({
      where: { emailNormalized: 'suspended@example.com' },
      data: { status: 'SUSPENDED' },
    });
    await prisma.user.create({
      data: {
        fullName: 'Seed User',
        email: 'seed@tracepilot.example.invalid',
        emailNormalized: 'seed@tracepilot.example.invalid',
        passwordHash: `!disabled-demo-account:${crypto.randomBytes(24).toString('hex')}`,
        status: 'ACTIVE',
      },
    });

    for (const attempt of [
      { email: 'active@example.com', password: 'Wrong-Password-123456' },
      { email: 'unknown@example.com', password: VALID_PASSWORD },
      { email: 'suspended@example.com', password: VALID_PASSWORD },
      { email: 'seed@tracepilot.example.invalid', password: VALID_PASSWORD },
    ]) {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .set(CSRF_HEADER, '1')
        .send(attempt)
        .expect(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(res.headers['set-cookie']).toBeUndefined();
    }
    expect(await prisma.session.count()).toBe(0);
  });

  it('enforces register, login IP, and failed-account rate limits, and fails closed when Redis down', async () => {
    const app = buildApp({
      registerMax: 2,
      loginIpMax: 50,
      loginAcctMax: 2,
      loginAcctWindowSec: 1,
    });
    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'U1', email: 'u1@example.com', password: VALID_PASSWORD })
      .expect(202);
    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'U2', email: 'u2@example.com', password: VALID_PASSWORD })
      .expect(202);
    const blocked = await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'U3', email: 'u3@example.com', password: VALID_PASSWORD })
      .expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .send({ email: 'acct@example.com', password: 'bad' })
      .expect(401);
    await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .send({ email: 'acct@example.com', password: 'bad' })
      .expect(401);
    await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .send({ email: 'acct@example.com', password: 'bad' })
      .expect(429);

    const brokenStore: RedisCounterStore = {
      increment: async () => {
        const { ServiceUnavailableError } = await import('../../src/lib/errors.js');
        throw new ServiceUnavailableError('Rate limiting service unavailable.');
      },
      get: async () => {
        const { ServiceUnavailableError } = await import('../../src/lib/errors.js');
        throw new ServiceUnavailableError('Rate limiting service unavailable.');
      },
      del: async () => {},
    };
    const downApp = buildApp({ storeOverride: brokenStore });
    await request(downApp)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Down', email: 'down@example.com', password: VALID_PASSWORD })
      .expect(503);
  });

  it('propagates correlation ID, handles malformed JSON, and keeps health routes operational', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('x-request-id', 'corr-2c-1')
      .send({ fullName: 'Corr', email: 'corr@example.com', password: VALID_PASSWORD })
      .expect(202);
    expect(res.body.requestId).toBe('corr-2c-1');

    await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .set('Content-Type', 'application/json')
      .send('{bad')
      .expect(400);

    await request(app).get('/healthz').expect(200);
    await request(app).get('/readyz').expect(200);
  });
});
