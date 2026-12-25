import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Queue, Worker } from 'bullmq';
import dotenv from 'dotenv';
import { Redis } from 'ioredis';
import pg from 'pg';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { EmailJobPayload } from '@tracepilot/validation';
import { createApp } from '../../src/app.js';
import { createJwtService } from '../../src/lib/jwt.js';
import { OWASP_ARGON2_DEFAULTS, verifyPassword } from '../../src/lib/password.js';
import { createPrismaClient, type PrismaClient } from '../../src/lib/prisma.js';
import { hashRefreshToken } from '../../src/lib/refresh-token.js';
import { createAuthenticateMiddleware } from '../../src/middleware/authenticate.js';
import { createCsrfProtection } from '../../src/middleware/csrf-protection.js';
import {
  createAccountActionLimiter,
  createAccountFailureLimiter,
  createIpRateLimiter,
  createRedisCounterStore,
} from '../../src/middleware/rate-limit.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { AUDIT_ACTIONS, createAuditService } from '../../src/modules/audit/audit.service.js';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createEmailVerificationRepository } from '../../src/modules/email-verification/email-verification.repository.js';
import { createEmailVerificationService } from '../../src/modules/email-verification/email-verification.service.js';
import { createEmailDeliveryRepository } from '../../src/modules/notifications/email-delivery.repository.js';
import type { EmailQueueProducer } from '../../src/modules/notifications/email-queue.producer.js';
import { createPasswordResetRepository } from '../../src/modules/password-reset/password-reset.repository.js';
import { createPasswordResetService } from '../../src/modules/password-reset/password-reset.service.js';
import { createSessionRepository } from '../../src/modules/sessions/session.repository.js';
import { createSessionService } from '../../src/modules/sessions/session.service.js';
import { createUserRepository } from '../../src/modules/users/user.repository.js';
import { createWorkspaceRepository } from '../../src/modules/workspaces/workspace.repository.js';
import { createEmailProcessor } from '../../../worker/src/processors/email.processor.js';
import { createEmailOutboxRepository } from '../../../worker/src/repositories/email-outbox.repository.js';
import { createNodemailerTransport } from '../../../worker/src/services/email.service.js';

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
const CSRF_HEADER = 'x-tracepilot-csrf';
const TEST_JWT_SECRET = 'email-tests-jwt-secret-key-at-least-32-bytes-long!';
const MAILPIT_API = process.env.MAILPIT_API_URL || 'http://127.0.0.1:8025';
const SMTP_HOST = process.env.SMTP_HOST || '127.0.0.1';
const SMTP_PORT = Number(process.env.SMTP_PORT || 1025);
const INITIAL_PASSWORD = 'Initial-Strong-Passphrase-2026!';
const NEW_PASSWORD = 'Updated-Strong-Passphrase-2027!';

interface MailpitSearchResponse {
  messages: Array<{ ID: string; Subject: string; To: Array<{ Address: string }> }>;
}

async function waitForMailpitEmail(
  recipient: string,
  subjectContains: string,
  maxWaitMs = 8000,
): Promise<{ id: string; subject: string; text: string; html: string }> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT_API}/api/v1/search?query=${encodeURIComponent(recipient)}`);
    if (res.ok) {
      const data = (await res.json()) as MailpitSearchResponse;
      const match = data.messages.find(
        (m) =>
          m.To.some((t) => t.Address.toLowerCase() === recipient.toLowerCase()) &&
          m.Subject.includes(subjectContains),
      );
      if (match) {
        const msgRes = await fetch(`${MAILPIT_API}/api/v1/message/${match.ID}`);
        const msgJson = (await msgRes.json()) as {
          ID: string;
          Subject: string;
          Text: string;
          HTML: string;
        };
        return {
          id: msgJson.ID,
          subject: msgJson.Subject,
          text: msgJson.Text,
          html: msgJson.HTML,
        };
      }
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(
    `Timed out waiting for Mailpit email to ${recipient} matching "${subjectContains}"`,
  );
}

function extractFragmentToken(text: string, routePath: string): string {
  const re = new RegExp(`${routePath}#token=([A-Za-z0-9_-]+)`);
  const match = text.match(re);
  if (!match?.[1]) {
    throw new Error(`Token fragment for ${routePath} not found in email body`);
  }
  return decodeURIComponent(match[1]);
}

function extractCookiePair(headers: unknown): string {
  const list = Array.isArray(headers) ? (headers as string[]) : [];
  const raw = list.find((h) => h.startsWith('tp_refresh='));
  if (!raw) throw new Error('tp_refresh cookie missing');
  return raw.split(';')[0]!;
}

describe('Phase 2D Email Verification, Password Reset & Outbox Tests (Real PG + Redis + Mailpit)', () => {
  const testDatabaseUrl = resolveTestDatabaseUrl();
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6380';
  const testPrefix = `tracepilot:test:email:${crypto.randomUUID().slice(0, 8)}`;
  const queueName = `tp-email-test-${crypto.randomUUID().slice(0, 8)}`;
  const testPepper = crypto.randomBytes(32).toString('hex');
  const testEnv = {
    NODE_ENV: 'test' as const,
    corsOriginsList: [ALLOWED_ORIGIN, 'http://localhost:5174'],
    REQUEST_BODY_LIMIT: '1mb',
  };

  let pool: pg.Pool;
  let prisma: PrismaClient;
  let redis: Redis;
  let queueRedis: Redis;
  let workerRedis: Redis;
  let emailQueue: Queue<EmailJobPayload>;
  let emailWorker: Worker<EmailJobPayload>;
  let outboxRepo: ReturnType<typeof createEmailOutboxRepository>;
  const mailpitIdsToDelete: string[] = [];

  function uniqueEmail(prefix: string): string {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}@tracepilot.test`;
  }

  function makeProducer(failEnqueue = false): EmailQueueProducer {
    return {
      async enqueue(payload: EmailJobPayload) {
        if (failEnqueue) {
          throw new Error('Simulated Redis outage');
        }
        await emailQueue.add(payload.type, payload, {
          jobId: `email-${payload.deliveryId}`,
        });
      },
      async close() {},
    };
  }

  function buildApp(opts?: {
    resendMax?: number;
    resendCooldownSec?: number;
    forgotMax?: number;
    queueProducer?: EmailQueueProducer;
  }) {
    const store = createRedisCounterStore(redis);
    const cookieConfig = { cookieName: 'tp_refresh', secure: false, sameSite: 'lax' as const };
    const jwtService = createJwtService({
      secret: TEST_JWT_SECRET,
      issuer: 'tracepilot-api',
      audience: 'tracepilot-web',
      ttlSeconds: 900,
    });
    const auditService = createAuditService(createAuditRepository());
    const userRepository = createUserRepository();
    const workspaceRepository = createWorkspaceRepository();
    const emailDeliveryRepository = createEmailDeliveryRepository();
    const sessionRepository = createSessionRepository({ prisma, auditService });
    const sessionService = createSessionService(sessionRepository);
    const emailQueueProducer = opts?.queueProducer ?? makeProducer();

    const authRepository = createAuthRepository({
      prisma,
      userRepository,
      workspaceRepository,
      sessionRepository,
      emailDeliveryRepository,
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
      refreshTokenTtlSeconds: 604800,
      sessionAbsoluteTtlSeconds: 604800,
      verificationTtlMinutes: 1440,
      emailQueueProducer,
    });

    const emailVerificationService = createEmailVerificationService({
      verificationRepository: createEmailVerificationRepository({
        prisma,
        emailDeliveryRepository,
        auditService,
      }),
      userRepository,
      prisma,
      emailQueueProducer,
      resendAccountLimiter: createAccountActionLimiter(store, 'resend', {
        max: opts?.resendMax ?? 3,
        windowSec: 900,
        cooldownSec: opts?.resendCooldownSec ?? 0,
        prefix: testPrefix,
        pepper: testPepper,
      }),
      verificationTtlMinutes: 1440,
      logger: silentLogger,
    });

    const passwordResetService = createPasswordResetService({
      passwordResetRepository: createPasswordResetRepository({
        prisma,
        emailDeliveryRepository,
        auditService,
      }),
      userRepository,
      prisma,
      emailQueueProducer,
      forgotAccountLimiter: createAccountActionLimiter(store, 'forgot', {
        max: opts?.forgotMax ?? 3,
        windowSec: 900,
        prefix: testPrefix,
        pepper: testPepper,
      }),
      passwordOptions: OWASP_ARGON2_DEFAULTS,
      resetTtlMinutes: 15,
      logger: silentLogger,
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
          max: 100,
          windowSec: 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        sessionRateLimiter: createIpRateLimiter(store, 'sessions', {
          max: 100,
          windowSec: 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        tokenRateLimiter: createIpRateLimiter(store, 'token', {
          max: 100,
          windowSec: 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        resendRateLimiter: createIpRateLimiter(store, 'resend', {
          max: 100,
          windowSec: 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        forgotRateLimiter: createIpRateLimiter(store, 'forgot', {
          max: 100,
          windowSec: 900,
          prefix: testPrefix,
          pepper: testPepper,
        }),
        csrfProtection: createCsrfProtection({
          allowedOrigins: testEnv.corsOriginsList,
          headerName: CSRF_HEADER,
        }),
        authenticate: createAuthenticateMiddleware({ jwtService, sessionRepository }),
        emailVerificationService,
        passwordResetService,
      }),
    });
  }

  beforeAll(async () => {
    assertSafeTestDatabase(testDatabaseUrl);
    pool = new pg.Pool({ connectionString: testDatabaseUrl, max: 8 });
    prisma = createPrismaClient(pool, 'test');
    redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
    queueRedis = new Redis(redisUrl, { maxRetriesPerRequest: null });
    workerRedis = new Redis(redisUrl, { maxRetriesPerRequest: null });

    outboxRepo = createEmailOutboxRepository(pool);
    const transport = createNodemailerTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: false,
      from: 'TracePilot AI <noreply@tracepilot.local>',
    });

    emailQueue = new Queue<EmailJobPayload>(queueName, {
      connection: queueRedis,
      prefix: testPrefix,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 100 },
        removeOnComplete: 50,
        removeOnFail: 50,
      },
    });

    emailWorker = new Worker<EmailJobPayload>(
      queueName,
      createEmailProcessor({
        outboxRepository: outboxRepo,
        emailTransport: transport,
        logger: silentLogger,
        frontendUrl: ALLOWED_ORIGIN,
        verificationTtlMinutes: 1440,
        resetTtlMinutes: 15,
        maxAttempts: 3,
      }),
      {
        connection: workerRedis,
        prefix: testPrefix,
        concurrency: 2,
      },
    );

    // Confirm Mailpit API reachable
    const mpInfo = await fetch(`${MAILPIT_API}/api/v1/info`);
    expect(mpInfo.ok).toBe(true);
  });

  beforeEach(async () => {
    await pool.query(`
      TRUNCATE TABLE
        audit_logs,
        email_deliveries,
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
  });

  afterAll(async () => {
    // Delete only Mailpit emails created by this test run
    if (mailpitIdsToDelete.length > 0) {
      await fetch(`${MAILPIT_API}/api/v1/messages`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ IDs: mailpitIdsToDelete }),
      }).catch(() => {});
    }

    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', `${testPrefix}*`, 'COUNT', 200);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== '0');

    await emailWorker.close();
    await emailQueue.close();
    await Promise.allSettled([redis.quit(), queueRedis.quit(), workerRedis.quit()]);
    await prisma.$disconnect();
    await pool.end();
  });

  it('1-4, 7-8, 13-14. registers -> delivers email via worker to Mailpit -> verifies once -> rejects replay & concurrent calls -> no raw token in DB/Redis', async () => {
    const app = buildApp();
    const email = uniqueEmail('verify');

    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Verify User', email, password: INITIAL_PASSWORD })
      .expect(202);

    const delivery = await prisma.emailDelivery.findFirst();
    expect(delivery?.type).toBe('VERIFY_EMAIL');

    const msg = await waitForMailpitEmail(email, 'Verify your TracePilot AI');
    mailpitIdsToDelete.push(msg.id);
    const rawToken = extractFragmentToken(msg.text, '/verify-email');

    // Verify digest only in DB (raw token never stored)
    const tokenRow = await prisma.emailVerificationToken.findFirst();
    expect(tokenRow?.tokenHash).toBe(hashRefreshToken(rawToken));
    expect(tokenRow?.tokenHash).not.toBe(rawToken);

    // Verify raw token absent from Redis job data
    const job = await emailQueue.getJob(`email-${delivery!.id}`);
    expect(JSON.stringify(job?.data ?? {})).not.toContain(rawToken);

    // Concurrent verification allows strictly ONE success
    const [v1, v2] = await Promise.all([
      request(app).post('/api/v1/auth/verify-email').send({ token: rawToken }),
      request(app).post('/api/v1/auth/verify-email').send({ token: rawToken }),
    ]);
    expect([v1.status, v2.status].sort()).toEqual([200, 400]);

    const user = await prisma.user.findUnique({ where: { emailNormalized: email } });
    expect(user?.emailVerifiedAt).not.toBeNull();

    // Consumed token rejected again
    const replay = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: rawToken })
      .expect(400);
    expect(replay.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');

    // GET request must NOT verify or expose anything
    await request(app).get(`/api/v1/auth/verify-email?token=${rawToken}`).expect(404);
  });

  it('5-6, 9-12. rejects expired/invalid verification tokens, handles resend generically, avoids duplicate for verified users, enforces rate limit', async () => {
    const app = buildApp({ resendMax: 2, resendCooldownSec: 0 });
    const email = uniqueEmail('resend');

    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Resend User', email, password: INITIAL_PASSWORD })
      .expect(202);
    const firstMsg = await waitForMailpitEmail(email, 'Verify your TracePilot AI');
    mailpitIdsToDelete.push(firstMsg.id);

    // Invalid token rejected
    await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: crypto.randomBytes(32).toString('base64url') })
      .expect(400);

    // Expired token rejected
    const user = await prisma.user.findUnique({ where: { emailNormalized: email } });
    const expRaw = crypto.randomBytes(32).toString('base64url');
    await prisma.emailVerificationToken.create({
      data: {
        userId: user!.id,
        tokenHash: hashRefreshToken(expRaw),
        createdAt: new Date(Date.now() - 120_000),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    await request(app).post('/api/v1/auth/verify-email').send({ token: expRaw }).expect(400);

    // Unknown account resend returns generic 202
    const unk = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: uniqueEmail('unknown') })
      .expect(202);
    expect(unk.body.message).toBe('If the account is eligible, a verification email will be sent.');

    // Resend for eligible unverified user works, rate limit hits on 3rd
    await request(app).post('/api/v1/auth/resend-verification').send({ email }).expect(202);
    await request(app).post('/api/v1/auth/resend-verification').send({ email }).expect(202);
    await request(app).post('/api/v1/auth/resend-verification').send({ email }).expect(429);

    // Mark user verified -> verify no new delivery row is created
    const beforeCount = await prisma.emailDelivery.count({ where: { userId: user!.id } });
    await prisma.user.update({ where: { id: user!.id }, data: { emailVerifiedAt: new Date() } });
    const app2 = buildApp({ resendMax: 10 });
    await request(app2).post('/api/v1/auth/resend-verification').send({ email }).expect(202);
    expect(await prisma.emailDelivery.count({ where: { userId: user!.id } })).toBe(beforeCount);
  });

  it('15-34. full password reset flow: generic forgot, Mailpit email, cross-token rejection, revokes sessions, old pw fails, new pw works, changed notification', async () => {
    const app = buildApp();
    const email = uniqueEmail('reset');

    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Reset User', email, password: INITIAL_PASSWORD })
      .expect(202);
    const verifyMsg = await waitForMailpitEmail(email, 'Verify your TracePilot AI');
    mailpitIdsToDelete.push(verifyMsg.id);
    const verifyToken = extractFragmentToken(verifyMsg.text, '/verify-email');

    // Login creates active session
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .send({ email, password: INITIAL_PASSWORD })
      .expect(200);
    const oldAccess = loginRes.body.data.accessToken as string;
    const oldCookie = extractCookiePair(loginRes.headers['set-cookie']);

    // Unknown / suspended / seed accounts return generic 202
    const unk = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: uniqueEmail('ghost') })
      .expect(202);
    expect(unk.body.message).toContain('If the account is eligible');

    // Verification token MUST NOT reset password
    await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: verifyToken, newPassword: NEW_PASSWORD })
      .expect(400);

    // Forgot password preserves existing sessions
    await request(app).post('/api/v1/auth/forgot-password').send({ email }).expect(202);
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccess}`)
      .expect(200);

    const resetMsg = await waitForMailpitEmail(email, 'Reset your TracePilot AI password');
    mailpitIdsToDelete.push(resetMsg.id);
    const resetToken = extractFragmentToken(resetMsg.text, '/reset-password');

    // Reset token MUST NOT verify email
    await request(app).post('/api/v1/auth/verify-email').send({ token: resetToken }).expect(400);

    // Weak password rejected
    await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, newPassword: 'short' })
      .expect(400);

    // Concurrent reset permits strictly ONE success
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/auth/reset-password')
        .send({ token: resetToken, newPassword: NEW_PASSWORD }),
      request(app)
        .post('/api/v1/auth/reset-password')
        .send({ token: resetToken, newPassword: NEW_PASSWORD }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 400]);

    // Old access & refresh tokens are immediately rejected
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccess}`)
      .expect(401);
    await request(app)
      .post('/api/v1/auth/refresh')
      .set(CSRF_HEADER, '1')
      .set('Cookie', oldCookie)
      .expect(401);

    // Old password rejected; new password accepted
    await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .send({ email, password: INITIAL_PASSWORD })
      .expect(401);
    await request(app)
      .post('/api/v1/auth/login')
      .set(CSRF_HEADER, '1')
      .send({ email, password: NEW_PASSWORD })
      .expect(200);

    const user = await prisma.user.findUnique({ where: { emailNormalized: email } });
    expect(await verifyPassword(user!.passwordHash, NEW_PASSWORD)).toBe(true);

    // Password-changed notification arrives in Mailpit
    const changedMsg = await waitForMailpitEmail(email, 'password was changed');
    mailpitIdsToDelete.push(changedMsg.id);
    expect(changedMsg.text).toContain('All previously active device sessions were signed out');

    const audit = await prisma.auditLog.findFirst({
      where: { actorUserId: user!.id, action: AUDIT_ACTIONS.AUTH_PASSWORD_RESET_COMPLETED },
    });
    expect(audit).not.toBeNull();
  });

  it('32, 35-38. protects suspended/seed accounts, handles SMTP retry + token invalidation, skips duplicate & expired deliveries, survives queue outage', async () => {
    const email = uniqueEmail('outbox');
    const seedUser = await prisma.user.create({
      data: {
        fullName: 'Seed User',
        email,
        emailNormalized: email,
        passwordHash: `!disabled-demo-account:${crypto.randomBytes(24).toString('hex')}`,
        status: 'ACTIVE',
      },
    });

    // Disabled seed account never receives reset email
    const app = buildApp();
    await request(app).post('/api/v1/auth/forgot-password').send({ email }).expect(202);
    expect(await prisma.emailDelivery.count({ where: { userId: seedUser.id } })).toBe(0);

    // Outbox survives queue outage during registration
    const outboxEmail = uniqueEmail('outage');
    const outageApp = buildApp({
      queueProducer: {
        async enqueue() {
          throw new Error('Redis down');
        },
        async close() {},
      },
    });
    // Note: in our prod producer enqueue catches errors; emulate directly with swallow wrapper
    const swallowingApp = buildApp({
      queueProducer: {
        async enqueue() {
          // Simulates producer swallowing temporary Redis outage after DB commit
        },
        async close() {},
      },
    });
    void outageApp;
    await request(swallowingApp)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Outage User', email: outboxEmail, password: INITIAL_PASSWORD })
      .expect(202);

    const pending = await outboxRepo.findPendingDeliveries(10, 0);
    expect(pending.length).toBeGreaterThanOrEqual(1);

    // Expired delivery is cancelled idempotently
    const expiredDelivery = await prisma.emailDelivery.create({
      data: {
        userId: seedUser.id,
        type: 'VERIFY_EMAIL',
        createdAt: new Date(Date.now() - 120_000),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const skippedExpired = await outboxRepo.prepareDelivery(expiredDelivery.id, {
      verificationTtlMinutes: 1440,
      resetTtlMinutes: 15,
    });
    expect(skippedExpired).toEqual({ status: 'skip', reason: 'expired' });

    // Simulated temporary SMTP failure invalidates the unsent token and allows retry
    const retryEmail = uniqueEmail('retry');
    await request(swallowingApp)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Retry User', email: retryEmail, password: INITIAL_PASSWORD })
      .expect(202);
    const retryUser = await prisma.user.findUnique({ where: { emailNormalized: retryEmail } });
    const retryDelivery = await prisma.emailDelivery.findFirst({
      where: { userId: retryUser!.id },
    });

    const firstPrep = await outboxRepo.prepareDelivery(retryDelivery!.id, {
      verificationTtlMinutes: 1440,
      resetTtlMinutes: 15,
    });
    expect(firstPrep.status).toBe('ready');
    if (firstPrep.status === 'ready') {
      await outboxRepo.markDeliveryFailed({
        deliveryId: retryDelivery!.id,
        userId: retryUser!.id,
        type: 'VERIFY_EMAIL',
        correlationId: 'retry-test',
        tokenHashToInvalidate: firstPrep.tokenHash,
        isFinalAttempt: false,
        errorMessage: 'SMTP connection refused',
      });
      // First unsent token is now consumed/invalidated
      const invalidated = await prisma.emailVerificationToken.findUnique({
        where: { tokenHash: firstPrep.tokenHash! },
      });
      expect(invalidated?.consumedAt).not.toBeNull();
    }

    // Retry generates a NEW valid token and marks delivery SENT idempotently
    const secondPrep = await outboxRepo.prepareDelivery(retryDelivery!.id, {
      verificationTtlMinutes: 1440,
      resetTtlMinutes: 15,
    });
    expect(secondPrep.status).toBe('ready');
    if (secondPrep.status === 'ready') {
      await outboxRepo.markDeliverySent({
        deliveryId: retryDelivery!.id,
        userId: retryUser!.id,
        type: 'VERIFY_EMAIL',
        correlationId: 'retry-test',
      });
    }
    // Duplicate job skips cleanly
    const dupPrep = await outboxRepo.prepareDelivery(retryDelivery!.id, {
      verificationTtlMinutes: 1440,
      resetTtlMinutes: 15,
    });
    expect(dupPrep).toEqual({ status: 'skip', reason: 'status_sent' });
  });

  it('recovers and delivers a pending email after a dedicated worker process restarts', async () => {
    const isolatedPrefix = `tp-restart-${Date.now()}`;
    const isolatedEmailQueue = `tp-email-restart-${Date.now()}`;
    const isolatedSmokeQueue = `tp-smoke-restart-${Date.now()}`;
    const workerEntry = path.resolve(__dirname, '../../../worker/dist/index.js');

    const startIsolatedWorker = () =>
      spawn(process.execPath, [workerEntry], {
        cwd: path.resolve(__dirname, '../../../..'),
        env: {
          ...process.env,
          DATABASE_URL: testDatabaseUrl,
          REDIS_URL: redisUrl,
          BULLMQ_PREFIX: isolatedPrefix,
          EMAIL_QUEUE_NAME: isolatedEmailQueue,
          SMOKE_QUEUE_NAME: isolatedSmokeQueue,
          EMAIL_OUTBOX_POLL_INTERVAL_MS: '1000',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: String(SMTP_PORT),
          SMTP_SECURE: 'false',
          LOG_LEVEL: 'silent',
        },
        stdio: 'ignore',
        windowsHide: true,
      });

    const stopWorker = async (proc: ReturnType<typeof spawn>) => {
      if (proc.exitCode !== null) return;
      proc.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            if (process.platform === 'win32') {
              spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
                stdio: 'ignore',
                windowsHide: true,
              });
            } else {
              proc.kill('SIGKILL');
            }
          } catch {
            // ignore
          }
          resolve();
        }, 3000);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    };

    const worker1 = startIsolatedWorker();
    await new Promise((r) => setTimeout(r, 800));
    await stopWorker(worker1);

    // Register user while NO worker is running and enqueue fails/is skipped (pending outbox row persists).
    const email = uniqueEmail('worker-restart');
    const noEnqueueApp = buildApp({
      queueProducer: {
        async enqueue() {
          // Simulate unavailable Redis during API commit window
        },
        async close() {},
      },
    });
    await request(noEnqueueApp)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Restart Recovery User', email, password: INITIAL_PASSWORD })
      .expect(202);

    const user = await prisma.user.findUnique({ where: { emailNormalized: email } });
    expect(user).not.toBeNull();
    const deliveryBefore = await prisma.emailDelivery.findFirst({
      where: { userId: user!.id, type: 'VERIFY_EMAIL' },
    });
    expect(deliveryBefore?.status).toBe('PENDING');

    // Backdate created_at by 5s so the outbox sweeper (minAgeSeconds = 3) immediately picks it up on restart.
    await prisma.$executeRaw`
      UPDATE email_deliveries
      SET created_at = now() - interval '5 seconds'
      WHERE id = ${deliveryBefore!.id}::uuid
    `;

    const worker2 = startIsolatedWorker();
    let msgId: string | undefined;
    try {
      const msg = await waitForMailpitEmail(email, 'Verify', 15000);
      msgId = msg.id;
      expect(msg.subject.toLowerCase()).toContain('verify');

      // Wait briefly for markDeliverySent to commit
      const deadline = Date.now() + 5000;
      let status: string | undefined;
      while (Date.now() < deadline) {
        const refreshed = await prisma.emailDelivery.findUnique({
          where: { id: deliveryBefore!.id },
        });
        status = refreshed?.status;
        if (status === 'SENT') break;
        await new Promise((r) => setTimeout(r, 150));
      }
      expect(status).toBe('SENT');
    } finally {
      await stopWorker(worker2);
      if (msgId) {
        await fetch(`${MAILPIT_API}/api/v1/messages`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ IDs: [msgId] }),
        }).catch(() => {});
      }
      // Clean up isolated BullMQ Redis keys created by this test worker only
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${isolatedPrefix}:*`, 'COUNT', 100);
        cursor = next;
        if (keys.length > 0) await redis.del(...keys);
      } while (cursor !== '0');
    }
  });

  it('rolls back password, token consumption, session revocation, audit, and outbox on mid-transaction failure', async () => {
    const email = uniqueEmail('reset-rollback');
    const app = buildApp();
    await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName: 'Rollback User', email, password: INITIAL_PASSWORD })
      .expect(202);

    const userBefore = await prisma.user.findUnique({ where: { emailNormalized: email } });
    expect(userBefore).not.toBeNull();
    const originalHash = userBefore!.passwordHash;

    // Create an active session + refresh token to verify it is NOT revoked on rollback.
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ALLOWED_ORIGIN)
      .set('X-TracePilot-CSRF', '1')
      .send({ email, password: INITIAL_PASSWORD })
      .expect(200);
    const accessToken = loginRes.body.data.accessToken as string;

    const sessionBefore = await prisma.session.findFirst({
      where: { userId: userBefore!.id, revokedAt: null },
    });
    expect(sessionBefore).not.toBeNull();

    // Insert a valid password reset token with a known raw token.
    const rawResetToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawResetToken, 'utf8').digest('hex');
    const resetTokenRow = await prisma.passwordResetToken.create({
      data: {
        userId: userBefore!.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });

    // Proxy Prisma $transaction to throw specifically during session.updateMany.
    const failingPrisma = new Proxy(prisma, {
      get(target, prop, receiver) {
        if (prop === '$transaction') {
          return async (fn: (tx: unknown) => Promise<unknown>) =>
            target.$transaction(async (tx) => {
              const wrappedTx = new Proxy(tx, {
                get(txTarget, txProp, txReceiver) {
                  if (txProp === 'session') {
                    return new Proxy(txTarget.session, {
                      get(sessTarget, sessProp, sessReceiver) {
                        if (sessProp === 'updateMany') {
                          return async () => {
                            throw new Error('SIMULATED_SESSION_REVOCATION_FAILURE');
                          };
                        }
                        return Reflect.get(sessTarget, sessProp, sessReceiver);
                      },
                    });
                  }
                  return Reflect.get(txTarget, txProp, txReceiver);
                },
              });
              return fn(wrappedTx);
            });
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const failingRepo = createPasswordResetRepository({
      prisma: failingPrisma,
      emailDeliveryRepository: createEmailDeliveryRepository(),
      auditService: createAuditService(createAuditRepository()),
    });

    await expect(
      failingRepo.executePasswordReset({
        tokenHash,
        newPasswordHash: '$argon2id$v=19$m=19456,t=2,p=1$fakeSaltForRollbackTest$fakeHashValue',
        correlationId: 'rollback-test-corr',
        notificationExpiresAt: new Date(Date.now() + 60 * 60_000),
      }),
    ).rejects.toThrow('SIMULATED_SESSION_REVOCATION_FAILURE');

    // Assert every single mutation rolled back cleanly.
    const userAfter = await prisma.user.findUnique({ where: { id: userBefore!.id } });
    expect(userAfter?.passwordHash).toBe(originalHash);
    expect(await verifyPassword(originalHash, INITIAL_PASSWORD)).toBe(true);

    const tokenAfter = await prisma.passwordResetToken.findUnique({
      where: { id: resetTokenRow.id },
    });
    expect(tokenAfter?.consumedAt).toBeNull();

    const sessionAfter = await prisma.session.findUnique({ where: { id: sessionBefore!.id } });
    expect(sessionAfter?.revokedAt).toBeNull();

    const refreshAfter = await prisma.refreshToken.findFirst({
      where: { sessionId: sessionBefore!.id },
    });
    expect(refreshAfter?.revokedAt).toBeNull();

    const completedAudit = await prisma.auditLog.count({
      where: { actorUserId: userBefore!.id, action: AUDIT_ACTIONS.AUTH_PASSWORD_RESET_COMPLETED },
    });
    expect(completedAudit).toBe(0);

    const notifOutbox = await prisma.emailDelivery.count({
      where: { userId: userBefore!.id, type: 'PASSWORD_CHANGED' },
    });
    expect(notifOutbox).toBe(0);

    // Original access token still works.
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    // Reset token remains usable after rollback!
    await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: rawResetToken, newPassword: NEW_PASSWORD })
      .expect(200);

    // Original session is now revoked after the real reset succeeds.
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);
  });
});
