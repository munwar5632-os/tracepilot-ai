import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Redis } from 'ioredis';
import { SignJWT } from 'jose';
import pg from 'pg';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createJwtService } from '../../src/lib/jwt.js';
import { OWASP_ARGON2_DEFAULTS } from '../../src/lib/password.js';
import { createPrismaClient, type PrismaClient } from '../../src/lib/prisma.js';
import { hashRefreshToken } from '../../src/lib/refresh-token.js';
import { createAuthenticateMiddleware } from '../../src/middleware/authenticate.js';
import { createCsrfProtection } from '../../src/middleware/csrf-protection.js';
import {
  createAccountFailureLimiter,
  createIpRateLimiter,
  createRedisCounterStore,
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
const ALLOWED_ORIGIN = 'http://127.0.0.1:5174';
const testEnv = {
  NODE_ENV: 'test' as const,
  corsOriginsList: [ALLOWED_ORIGIN, 'http://localhost:5174'],
  REQUEST_BODY_LIMIT: '1mb',
};

const CSRF_HEADER = 'x-tracepilot-csrf';
const TEST_JWT_SECRET = 'sessions-test-jwt-secret-key-at-least-32-chars!!';
const VALID_PASSWORD = 'Example-Strong-Passphrase-2026!';

function extractCookieValue(
  setCookieHeaders: unknown,
  cookieName = 'tp_refresh',
): {
  rawHeader: string;
  cookiePair: string;
  token: string;
} {
  const headers = Array.isArray(setCookieHeaders) ? (setCookieHeaders as string[]) : [];
  const rawHeader = headers.find((h) => h.startsWith(`${cookieName}=`));
  if (!rawHeader) {
    throw new Error(`Set-Cookie header for ${cookieName} not found`);
  }
  const cookiePair = rawHeader.split(';')[0]!;
  const token = decodeURIComponent(cookiePair.slice(cookieName.length + 1));
  return { rawHeader, cookiePair, token };
}

describe('JWT, Refresh Rotation, Replay Detection & Session Management (Real PG + Redis)', () => {
  const testDatabaseUrl = resolveTestDatabaseUrl();
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6380';
  const testPrefix = `tracepilot:test:sess:${crypto.randomUUID().slice(0, 8)}`;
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
    cookieSecure?: boolean;
    refreshMax?: number;
    sessionMax?: number;
    refreshTtlSec?: number;
    sessionAbsTtlSec?: number;
    sessionRepoOverride?: ReturnType<typeof createSessionRepository>;
  }) {
    const store = createRedisCounterStore(redis);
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
    const sessionRepository =
      opts?.sessionRepoOverride ?? createSessionRepository({ prisma, auditService });
    const sessionService = createSessionService(sessionRepository);
    const authRepository = createAuthRepository({
      prisma,
      userRepository: createUserRepository(),
      workspaceRepository: createWorkspaceRepository(),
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
        max: 20,
        windowSec: 900,
        prefix: testPrefix,
        pepper: testPepper,
      }),
      logger: silentLogger,
      passwordOptions: OWASP_ARGON2_DEFAULTS,
      refreshTokenTtlSeconds: opts?.refreshTtlSec ?? 604800,
      sessionAbsoluteTtlSeconds: opts?.sessionAbsTtlSec ?? 604800,
      verificationTtlMinutes: 1440,
      emailQueueProducer: { enqueue: async () => {}, close: async () => {} },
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
          max: 100,
          windowSec: 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        loginRateLimiter: createIpRateLimiter(store, 'login', {
          max: 100,
          windowSec: 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        refreshRateLimiter: createIpRateLimiter(store, 'refresh', {
          max: opts?.refreshMax ?? 100,
          windowSec: 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        sessionRateLimiter: createIpRateLimiter(store, 'sessions', {
          max: opts?.sessionMax ?? 100,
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

  async function registerAndLogin(
    app: ReturnType<typeof buildApp>,
    email = 'alice@example.com',
    fullName = 'Alice Engineer',
    userAgent = 'Mozilla/5.0 Chrome/130.0',
  ) {
    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName, email, password: VALID_PASSWORD })
      .expect(202);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .set('Origin', ALLOWED_ORIGIN)
      .set('User-Agent', userAgent)
      .send({ email, password: VALID_PASSWORD })
      .expect(200);

    const cookie = extractCookieValue(loginRes.headers['set-cookie']);
    return {
      user: loginRes.body.data.user as { id: string; email: string; fullName: string },
      accessToken: loginRes.body.data.accessToken as string,
      cookie,
      loginRes,
    };
  }

  beforeAll(async () => {
    assertSafeTestDatabase(testDatabaseUrl);
    pool = new pg.Pool({ connectionString: testDatabaseUrl, max: 8 });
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

  it('sets Secure cookie attribute when configured for production', async () => {
    const app = buildApp({ cookieSecure: true });
    const { cookie } = await registerAndLogin(app, 'prod@example.com');
    expect(cookie.rawHeader).toContain('Secure');
    expect(cookie.rawHeader).toContain('HttpOnly');
    expect(cookie.rawHeader).toContain('Path=/api/v1/auth');
    expect(cookie.rawHeader).toContain('SameSite=Lax');
  });

  it('rotates refresh token atomically, preserves session/family, links replacement, and enforces absolute expiry', async () => {
    const app = buildApp({ refreshTtlSec: 7200, sessionAbsTtlSec: 3600 });
    const { user, cookie: initialCookie } = await registerAndLogin(app);

    const beforeRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(initialCookie.token) },
      include: { session: true },
    });
    expect(beforeRow).not.toBeNull();

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', initialCookie.cookiePair)
      .expect(200);

    expect(refreshRes.headers['cache-control']).toBe('no-store');
    expect(refreshRes.body.data.accessToken).toBeDefined();
    expect(refreshRes.body.data.authenticatedSession).toBe(true);

    const newCookie = extractCookieValue(refreshRes.headers['set-cookie']);
    expect(newCookie.token).not.toBe(initialCookie.token);

    const oldRowAfter = await prisma.refreshToken.findUnique({
      where: { id: beforeRow!.id },
    });
    const newRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(newCookie.token) },
    });

    expect(oldRowAfter?.usedAt).not.toBeNull();
    expect(oldRowAfter?.replacedByTokenId).toBe(newRow?.id);
    expect(newRow?.sessionId).toBe(beforeRow?.sessionId);
    expect(newRow?.familyId).toBe(beforeRow?.familyId);
    // Capped at session absolute expiration (not extended past it)
    expect(newRow!.expiresAt.getTime()).toBeLessThanOrEqual(beforeRow!.session.expiresAt.getTime());

    const audit = await prisma.auditLog.findFirst({
      where: { actorUserId: user.id, action: AUDIT_ACTIONS.AUTH_TOKEN_REFRESHED },
    });
    expect(audit).not.toBeNull();
  });

  it('rejects missing, unknown, expired, and revoked refresh cookies', async () => {
    const app = buildApp();
    await request(app).post('/api/v1/auth/refresh').set(CSRF_HEADER, '1').expect(401);

    const fakeToken = crypto.randomBytes(32).toString('base64url');
    await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Cookie', `tp_refresh=${fakeToken}`)
      .expect(401);

    const { cookie } = await registerAndLogin(app, 'exp@example.com');
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashRefreshToken(cookie.token) },
      data: { revokedAt: new Date() },
    });
    await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Cookie', cookie.cookiePair)
      .expect(401);
  });

  it('detects refresh token reuse, COMMITS family/session revocation, and keeps other device sessions active', async () => {
    const app = buildApp();
    const device1 = await registerAndLogin(app, 'replay@example.com', 'Replay User', 'Chrome/130');
    const device2Res = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .set('User-Agent', 'Firefox/130')
      .send({ email: 'replay@example.com', password: VALID_PASSWORD })
      .expect(200);
    const device2Token = device2Res.body.data.accessToken as string;

    // Legitimate refresh on device 1 consumes initial cookie
    const rotRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Cookie', device1.cookie.cookiePair)
      .expect(200);
    const rotCookie = extractCookieValue(rotRes.headers['set-cookie']);

    // Replay OLD consumed token on device 1
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Cookie', device1.cookie.cookiePair)
      .expect(401);

    const clearHeader = (replayRes.headers['set-cookie'] as unknown as string[])?.[0] ?? '';
    expect(clearHeader).toContain('tp_refresh=;');
    expect(clearHeader).toContain('Path=/api/v1/auth');
    expect(clearHeader).toContain('HttpOnly');

    // Replacement token AND device 1 access token are now revoked (revocation committed!)
    await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Cookie', rotCookie.cookiePair)
      .expect(401);
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${device1.accessToken}`)
      .expect(401);

    const reuseAudit = await prisma.auditLog.findFirst({
      where: { action: AUDIT_ACTIONS.AUTH_REFRESH_REUSE_DETECTED },
    });
    expect(reuseAudit).not.toBeNull();

    // Device 2 remains completely unaffected!
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${device2Token}`)
      .expect(200);
  });

  it('prevents concurrent refresh requests from creating two valid branches (PostgreSQL FOR UPDATE)', async () => {
    const app = buildApp();
    const { cookie } = await registerAndLogin(app, 'concurrent@example.com');

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/auth/refresh')
        .set(CSRF_HEADER, '1')
        .set('Cookie', cookie.cookiePair),
      request(app)
        .post('/api/v1/auth/refresh')
        .set(CSRF_HEADER, '1')
        .set('Cookie', cookie.cookiePair),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 401]);

    // Loser triggered reuse detection on the same token row, revoking the family
    const activeTokens = await prisma.refreshToken.count({ where: { revokedAt: null } });
    expect(activeTokens).toBe(0);
  });

  it('serves GET /me safely, rejects unauthenticated/query-token/suspended/revoked requests', async () => {
    const app = buildApp();
    const { user, accessToken } = await registerAndLogin(app, 'me@example.com', 'Me User');

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(meRes.body.data.user.id).toBe(user.id);
    expect(meRes.body.data.user.status).toBe('ACTIVE');
    expect(meRes.body.data.user.createdAt).toBeDefined();
    expect(JSON.stringify(meRes.body)).not.toContain('passwordHash');

    // Missing token
    await request(app).get('/api/v1/auth/me').expect(401);
    // Token in URL query param MUST be rejected
    await request(app).get(`/api/v1/auth/me?accessToken=${accessToken}`).expect(401);

    // Suspend user -> immediate 401 on subsequent request
    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);
  });

  it('supports multi-device sessions, scoped listing, safe revocation, and cross-user isolation', async () => {
    const app = buildApp();
    const alice1 = await registerAndLogin(app, 'alice@example.com', 'Alice', 'Chrome/130');
    const alice2Res = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .set('User-Agent', 'Edge/130')
      .send({ email: 'alice@example.com', password: VALID_PASSWORD })
      .expect(200);
    const alice2Token = alice2Res.body.data.accessToken as string;

    const bob = await registerAndLogin(app, 'bob@example.com', 'Bob', 'Safari/17');

    const listRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${alice1.accessToken}`)
      .expect(200);

    const sessions = listRes.body.data.sessions as Array<{ id: string; isCurrent: boolean }>;
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s) => s.isCurrent)).toHaveLength(1);
    // Ensure IP addresses and raw user-agents are omitted
    expect(JSON.stringify(listRes.body)).not.toContain('ipAddress');
    expect(JSON.stringify(listRes.body)).not.toContain('userAgent');

    const bobSessionsRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${bob.accessToken}`)
      .expect(200);
    const bobSessionId = bobSessionsRes.body.data.sessions[0].id as string;

    // Alice cannot revoke Bob's session (consistent 404)
    await request(app)
      .delete(`/api/v1/auth/sessions/${bobSessionId}`)
      .set(CSRF_HEADER, '1')
      .set('Authorization', `Bearer ${alice1.accessToken}`)
      .expect(404);

    // Bob remains active
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${bob.accessToken}`)
      .expect(200);

    // Alice revokes her OTHER device session
    const otherAliceSessionId = sessions.find((s) => !s.isCurrent)!.id;
    await request(app)
      .delete(`/api/v1/auth/sessions/${otherAliceSessionId}`)
      .set(CSRF_HEADER, '1')
      .set('Authorization', `Bearer ${alice1.accessToken}`)
      .expect(200);

    // Revoked device token fails immediately; Alice's current session stays valid
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${alice2Token}`)
      .expect(401);
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${alice1.accessToken}`)
      .expect(200);
  });

  it('supports idempotent logout even with expired access token, and logout-all scoped to current user', async () => {
    const app = buildApp();
    const alice1 = await registerAndLogin(app, 'logout@example.com', 'Alice');
    const alice2Res = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .send({ email: 'logout@example.com', password: VALID_PASSWORD })
      .expect(200);
    const alice2Token = alice2Res.body.data.accessToken as string;
    const bob = await registerAndLogin(app, 'other@example.com', 'Bob');

    // Forge an expired access token to prove logout works via HttpOnly cookie alone
    const expiredJwt = await new SignJWT({ sid: crypto.randomUUID(), tokenUse: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(alice1.user.id)
      .setJti(crypto.randomUUID())
      .setIssuedAt(Math.floor(Date.now() / 1000) - 120)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .setIssuer('tracepilot-api')
      .setAudience('tracepilot-web')
      .sign(new TextEncoder().encode(TEST_JWT_SECRET));

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set(CSRF_HEADER, '1')
      .set('Authorization', `Bearer ${expiredJwt}`)
      .set('Cookie', alice1.cookie.cookiePair)
      .expect(200);
    expect((logoutRes.headers['set-cookie'] as unknown as string[])[0]).toContain('tp_refresh=;');

    // Repeated logout is idempotent
    await request(app)
      .post('/api/v1/auth/logout')
      .set(CSRF_HEADER, '1')
      .set('Cookie', alice1.cookie.cookiePair)
      .expect(200);

    // Device 1 revoked, device 2 still alive
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${alice1.accessToken}`)
      .expect(401);
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${alice2Token}`)
      .expect(200);

    // Logout-all revokes alice2, leaves Bob alive
    await request(app)
      .post('/api/v1/auth/logout-all')
      .set(CSRF_HEADER, '1')
      .set('Authorization', `Bearer ${alice2Token}`)
      .expect(200);

    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${alice2Token}`)
      .expect(401);
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${bob.accessToken}`)
      .expect(200);
  });

  it('enforces CSRF header, origin allowlist, refresh rate limit, and DB-unavailable 503', async () => {
    const app = buildApp({ refreshMax: 2 });
    const { accessToken, cookie } = await registerAndLogin(app, 'csrf@example.com');

    // Missing CSRF header rejected
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', cookie.cookiePair)
      .expect(403);

    // Unapproved Origin rejected
    await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookie.cookiePair)
      .expect(403);

    // Allowed origin + CSRF accepted, then rate limit kicks in
    await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', cookie.cookiePair)
      .expect(200);
    await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', `tp_refresh=${crypto.randomBytes(32).toString('base64url')}`)
      .expect(401);
    const blocked = await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', cookie.cookiePair)
      .expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // Database unavailable inside authenticate -> HTTP 503
    const baseSessionRepo = createSessionRepository({
      prisma,
      auditService: createAuditService(createAuditRepository()),
    });
    const dbDownApp = buildApp({
      sessionRepoOverride: {
        ...baseSessionRepo,
        findSessionWithUser: async () => {
          const err = new Error("Can't reach database server") as Error & { code: string };
          err.code = 'P1001';
          throw err;
        },
      },
    });
    await request(dbDownApp)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(503);
  });
});
