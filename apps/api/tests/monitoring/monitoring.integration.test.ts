import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Redis } from 'ioredis';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createAuthorizationService } from '../../src/authorization/authorization.service.js';
import { createDatabaseClient } from '../../src/config/database.js';
import { parseApiEnv } from '../../src/config/env.js';
import { createJwtService } from '../../src/lib/jwt.js';
import { createAuthenticateMiddleware } from '../../src/middleware/authenticate.js';
import { createRequireWorkspaceAccess } from '../../src/middleware/require-workspace-access.js';
import { createAuditController } from '../../src/modules/audit/audit.controller.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import { createEnvironmentRepository } from '../../src/modules/environments/environment.repository.js';
import { createEnvironmentService } from '../../src/modules/environments/environment.service.js';
import { createHealthCheckRepository } from '../../src/modules/health-checks/health-check.repository.js';
import { createHealthCheckService } from '../../src/modules/health-checks/health-check.service.js';
import { createMemberRepository } from '../../src/modules/members/member.repository.js';
import { createMemberService } from '../../src/modules/members/member.service.js';
import { createProjectRepository } from '../../src/modules/projects/project.repository.js';
import { createProjectService } from '../../src/modules/projects/project.service.js';
import { createServiceRepository } from '../../src/modules/services/service.repository.js';
import { createServiceService } from '../../src/modules/services/service.service.js';
import { createSessionRepository } from '../../src/modules/sessions/session.repository.js';
import { createWorkspaceRepository } from '../../src/modules/workspaces/workspace.repository.js';
import { createWorkspaceRouter } from '../../src/modules/workspaces/workspace.routes.js';
import { createWorkspaceService } from '../../src/modules/workspaces/workspace.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

function resolveTestDatabaseUrl(): string {
  const base = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL missing');
  const parsed = new URL(base);
  parsed.pathname = '/tracepilot_test';
  if (parsed.port !== '5434' || parsed.pathname !== '/tracepilot_test') {
    throw new Error(`Refusing unsafe test DB: ${parsed.port}${parsed.pathname}`);
  }
  return parsed.toString();
}

describe('Phase 4A Service Monitoring, Target Policy & Health Check Integration (Real PG + Redis)', () => {
  const testDbUrl = resolveTestDatabaseUrl();
  const jwtSecret = crypto.randomBytes(32).toString('hex');
  const redisPrefix = `tp:test:mon:${Date.now()}`;
  const logger = pino({ level: 'silent' });

  let demoServer: http.Server;
  let demoPort = 0;
  let demoMode: 'healthy' | 'unhealthy' | 'slow' = 'healthy';

  let db: ReturnType<typeof createDatabaseClient>;
  let redis: Redis;
  let jwtService: ReturnType<typeof createJwtService>;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    demoServer = http.createServer((req, res) => {
      if (req.url === '/health' || req.url === '/readyz') {
        if (demoMode === 'unhealthy') {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'unhealthy', secret: 'do-not-store' }));
          return;
        }
        if (demoMode === 'slow') {
          const timer = setTimeout(() => {
            if (!res.writableEnded) {
              res.writeHead(200);
              res.end('ok');
            }
          }, 1500);
          req.on('close', () => clearTimeout(timer));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => {
      demoServer.listen(0, '127.0.0.1', () => {
        demoPort = (demoServer.address() as AddressInfo).port;
        resolve();
      });
    });

    const env = parseApiEnv({
      NODE_ENV: 'test',
      DATABASE_URL: testDbUrl,
      REDIS_URL: process.env.REDIS_URL || 'redis://127.0.0.1:6380',
      JWT_ACCESS_SECRET: jwtSecret,
      MONITORING_APPROVED_TARGETS: `http://127.0.0.1:${demoPort}/health,http://127.0.0.1:${demoPort}/readyz`,
      MONITORING_ALLOW_LOOPBACK_TARGETS: 'true',
      MONITORING_CHECK_COOLDOWN_SEC: '1',
    });

    db = createDatabaseClient(env);
    redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2 });
    jwtService = createJwtService({
      secret: env.JWT_ACCESS_SECRET,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      ttlSeconds: 900,
    });

    const auditService = createAuditService(createAuditRepository());
    const sessionRepository = createSessionRepository({ prisma: db.prisma, auditService });
    const authorizationService = createAuthorizationService(db.prisma);
    const monitoringPolicy = {
      approvedTargets: env.monitoringApprovedTargetsList,
      allowLoopbackTargets: env.MONITORING_ALLOW_LOOPBACK_TARGETS,
      isProduction: false,
    };

    const serviceRepository = createServiceRepository();
    const serviceService = createServiceService({
      prisma: db.prisma,
      serviceRepository,
      authorizationService,
      auditService,
      policy: monitoringPolicy,
    });
    const healthCheckService = createHealthCheckService({
      prisma: db.prisma,
      redis,
      serviceRepository,
      healthCheckRepository: createHealthCheckRepository(),
      auditService,
      policy: monitoringPolicy,
      cooldownSec: env.MONITORING_CHECK_COOLDOWN_SEC,
      maxResponseBytes: env.MONITORING_MAX_RESPONSE_BYTES,
      keyPrefix: redisPrefix,
    });

    const workspaceRouter = createWorkspaceRouter({
      workspaceService: createWorkspaceService({
        prisma: db.prisma,
        workspaceRepository: createWorkspaceRepository(),
        authorizationService,
        auditService,
      }),
      memberService: createMemberService({
        prisma: db.prisma,
        memberRepository: createMemberRepository(),
        authorizationService,
        auditService,
      }),
      projectService: createProjectService({
        prisma: db.prisma,
        projectRepository: createProjectRepository(),
        authorizationService,
        auditService,
      }),
      environmentService: createEnvironmentService({
        prisma: db.prisma,
        environmentRepository: createEnvironmentRepository(),
        authorizationService,
        auditService,
      }),
      serviceService,
      healthCheckService,
      auditController: createAuditController(db.prisma, auditService),
      authenticate: createAuthenticateMiddleware({ jwtService, sessionRepository }),
      requireWorkspaceAccess: createRequireWorkspaceAccess(authorizationService),
    });

    app = createApp({
      env,
      logger,
      healthProviders: {
        checkDatabase: db.checkConnectivity,
        checkRedis: async () => ({ status: 'up', latencyMs: 1 }),
        checkAiService: async () => ({ status: 'up', latencyMs: 1 }),
      },
      workspaceRouter,
    });
  });

  beforeEach(() => {
    demoMode = 'healthy';
  });

  afterAll(async () => {
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', `${redisPrefix}*`, 'COUNT', 100);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== '0');

    await new Promise<void>((resolve, reject) => {
      demoServer.close((err) => (err ? reject(err) : resolve()));
    });
    await Promise.allSettled([db.close(), redis.quit()]);
  });

  async function seedUserWithToken(label: string, verified = true) {
    const email = `mon-${label}-${crypto.randomBytes(3).toString('hex')}@tracepilot.test`;
    const user = await db.prisma.user.create({
      data: {
        fullName: `Mon ${label}`,
        email,
        emailNormalized: email.toLowerCase(),
        passwordHash: 'not-used-in-test',
        emailVerifiedAt: verified ? new Date() : null,
      },
    });
    const session = await db.prisma.session.create({
      data: {
        userId: user.id,
        expiresAt: new Date(Date.now() + 86400_000),
      },
    });
    const signed = await jwtService.signAccessToken({ userId: user.id, sessionId: session.id });
    return { user, token: signed.token };
  }

  async function createWorkspaceProjectEnv(adminToken: string) {
    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `MonWS-${crypto.randomBytes(2).toString('hex')}` });
    expect(wsRes.status).toBe(201);
    const workspaceId = wsRes.body.data.workspace.id as string;

    const projRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Demo Project' });
    expect(projRes.status).toBe(201);
    const projectId = projRes.body.data.project.id as string;

    const envsRes = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(envsRes.status).toBe(200);
    const devEnvId = envsRes.body.data[0].id as string;

    return { workspaceId, projectId, devEnvId };
  }

  it('registers service with UNKNOWN status, enforces slug conflict & policy validation, updates, pauses, resumes, and archives', async () => {
    const admin = await seedUserWithToken('admin');
    const unverified = await seedUserWithToken('unv', false);
    const { workspaceId, projectId, devEnvId } = await createWorkspaceProjectEnv(admin.token);
    const base = `/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${devEnvId}/services`;

    // Unverified user rejected
    const unvRes = await request(app).get(base).set('Authorization', `Bearer ${unverified.token}`);
    expect(unvRes.status).toBe(403);

    // Unapproved target rejected
    const badTarget = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Forbidden',
        targetUrl: 'http://169.254.169.254/latest/meta-data',
      });
    expect(badTarget.status).toBe(400);

    // Invalid timeout >= interval rejected
    const badTimeout = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Bad Interval',
        targetUrl: `http://127.0.0.1:${demoPort}/health`,
        checkIntervalSeconds: 15,
        timeoutMs: 15000,
      });
    expect(badTimeout.status).toBe(400);

    // Register valid service
    const created = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'TracePilot Demo API',
        slug: 'demo-api',
        description: 'Local demo target',
        serviceType: 'HTTP_API',
        targetUrl: `http://127.0.0.1:${demoPort}/health`,
        httpMethod: 'GET',
        expectedStatusCode: 200,
        checkIntervalSeconds: 30,
        timeoutMs: 5000,
        failureThreshold: 2,
        recoveryThreshold: 2,
      });
    expect(created.status).toBe(201);
    expect(created.body.data.service.currentStatus).toBe('UNKNOWN');
    expect(created.body.data.service.configurationVersion).toBe(1);
    const serviceId = created.body.data.service.id as string;

    // Duplicate slug rejected
    const dup = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Dup',
        slug: 'demo-api',
        targetUrl: `http://127.0.0.1:${demoPort}/health`,
      });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('SERVICE_SLUG_CONFLICT');

    // Empty summary returns null percentage & hasSufficientData: false (NOT 100%)
    const emptySummary = await request(app)
      .get(`${base}/${serviceId}/health-summary`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(emptySummary.status).toBe(200);
    expect(emptySummary.body.data.summary.checkSuccessPercentage).toBeNull();
    expect(emptySummary.body.data.summary.hasSufficientData).toBe(false);

    // Update target URL increments configurationVersion
    const updated = await request(app)
      .patch(`${base}/${serviceId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ targetUrl: `http://127.0.0.1:${demoPort}/readyz` });
    expect(updated.status).toBe(200);
    expect(updated.body.data.service.configurationVersion).toBe(2);

    // Pause blocks check-now
    const paused = await request(app)
      .post(`${base}/${serviceId}/pause`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(paused.status).toBe(200);
    expect(paused.body.data.service.currentStatus).toBe('PAUSED');

    const checkWhilePaused = await request(app)
      .post(`${base}/${serviceId}/check-now`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(checkWhilePaused.status).toBe(409);
    expect(checkWhilePaused.body.error.code).toBe('SERVICE_PAUSED');

    // Resume resets to UNKNOWN
    const resumed = await request(app)
      .post(`${base}/${serviceId}/resume`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(resumed.status).toBe(200);
    expect(resumed.body.data.service.currentStatus).toBe('UNKNOWN');

    // Environment deletion blocked while service exists
    const env2 = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'Staging', type: 'STAGING' });
    expect(env2.status).toBe(201);
    const delEnv = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${devEnvId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(delEnv.status).toBe(409);
    expect(delEnv.body.error.code).toBe('ENVIRONMENT_HAS_SERVICES');

    // Archive service -> subsequent GET returns 404
    const archived = await request(app)
      .post(`${base}/${serviceId}/archive`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(archived.status).toBe(200);

    const afterArchive = await request(app)
      .get(`${base}/${serviceId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(afterArchive.status).toBe(404);
  });

  it('enforces RBAC (DEVELOPER vs VIEWER) and cross-workspace isolation', async () => {
    const admin = await seedUserWithToken('rbac-admin');
    const dev = await seedUserWithToken('rbac-dev');
    const viewer = await seedUserWithToken('rbac-viewer');
    const outsider = await seedUserWithToken('rbac-out');
    const { workspaceId, projectId, devEnvId } = await createWorkspaceProjectEnv(admin.token);

    await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ email: dev.user.email, role: 'DEVELOPER' });
    await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ email: viewer.user.email, role: 'VIEWER' });

    const base = `/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${devEnvId}/services`;

    // DEVELOPER can create
    const devCreate = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${dev.token}`)
      .send({ name: 'Dev Service', targetUrl: `http://127.0.0.1:${demoPort}/health` });
    expect(devCreate.status).toBe(201);
    const serviceId = devCreate.body.data.service.id as string;

    // DEVELOPER cannot archive
    const devArchive = await request(app)
      .post(`${base}/${serviceId}/archive`)
      .set('Authorization', `Bearer ${dev.token}`);
    expect(devArchive.status).toBe(403);

    // VIEWER can read service & history, cannot create or check-now
    expect(
      (await request(app).get(base).set('Authorization', `Bearer ${viewer.token}`)).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`${base}/${serviceId}/checks`)
          .set('Authorization', `Bearer ${viewer.token}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(base)
          .set('Authorization', `Bearer ${viewer.token}`)
          .send({ name: 'Nope', targetUrl: `http://127.0.0.1:${demoPort}/health` })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`${base}/${serviceId}/check-now`)
          .set('Authorization', `Bearer ${viewer.token}`)
      ).status,
    ).toBe(403);

    // Outsider gets 404 (no cross-workspace leak)
    expect(
      (
        await request(app)
          .get(`${base}/${serviceId}/checks`)
          .set('Authorization', `Bearer ${outsider.token}`)
      ).status,
    ).toBe(404);
  });

  it('executes real probes across HEALTHY -> DEGRADED -> DOWN -> recovery -> TIMEOUT, cooldown, duplicate executionId & history filtering', async () => {
    const admin = await seedUserWithToken('probe-admin');
    const { workspaceId, projectId, devEnvId } = await createWorkspaceProjectEnv(admin.token);
    const base = `/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${devEnvId}/services`;

    const created = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Lifecycle Service',
        targetUrl: `http://127.0.0.1:${demoPort}/health`,
        timeoutMs: 1000,
        failureThreshold: 2,
        recoveryThreshold: 2,
      });
    const serviceId = created.body.data.service.id as string;

    const waitCooldown = () => new Promise((r) => setTimeout(r, 1150));

    // 1. HEALTHY
    const execId = `manual-dup-${crypto.randomUUID()}`;
    const c1 = await request(app)
      .post(`${base}/${serviceId}/check-now`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ executionId: execId });
    expect(c1.status).toBe(200);
    expect(c1.body.data.check.outcome).toBe('SUCCESS');
    expect(c1.body.data.service.currentStatus).toBe('HEALTHY');

    // Immediate second request triggers cooldown 429
    const cooldownHit = await request(app)
      .post(`${base}/${serviceId}/check-now`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(cooldownHit.status).toBe(429);

    // Duplicate executionId rejected with 409
    const dupExec = await request(app)
      .post(`${base}/${serviceId}/check-now`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ executionId: execId });
    expect(dupExec.status).toBe(409);
    expect(dupExec.body.error.code).toBe('DUPLICATE_EXECUTION_ID');

    // 2. UNHEALTHY -> DEGRADED -> DOWN
    demoMode = 'unhealthy';
    await waitCooldown();
    const c2 = await request(app)
      .post(`${base}/${serviceId}/check-now`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(c2.body.data.check.outcome).toBe('FAILURE');
    expect(c2.body.data.check.httpStatusCode).toBe(503);
    expect(c2.body.data.check.failureCategory).toBe('UNEXPECTED_STATUS');
    expect(c2.body.data.service.currentStatus).toBe('DEGRADED');

    await waitCooldown();
    const c3 = await request(app)
      .post(`${base}/${serviceId}/check-now`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(c3.body.data.service.currentStatus).toBe('DOWN');

    // 3. Recovery threshold (requires 2 successes)
    demoMode = 'healthy';
    await waitCooldown();
    const c4 = await request(app)
      .post(`${base}/${serviceId}/check-now`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(c4.body.data.service.currentStatus).toBe('DOWN');
    expect(c4.body.data.service.consecutiveSuccesses).toBe(1);

    await waitCooldown();
    const c5 = await request(app)
      .post(`${base}/${serviceId}/check-now`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(c5.body.data.service.currentStatus).toBe('HEALTHY');

    // 4. SLOW -> TIMEOUT
    demoMode = 'slow';
    await waitCooldown();
    const c6 = await request(app)
      .post(`${base}/${serviceId}/check-now`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(c6.body.data.check.outcome).toBe('FAILURE');
    expect(c6.body.data.check.failureCategory).toBe('TIMEOUT');

    // 5. History pagination & filtering (zero raw response secrets stored)
    const histPage1 = await request(app)
      .get(`${base}/${serviceId}/checks?limit=2`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(histPage1.status).toBe(200);
    expect(histPage1.body.data).toHaveLength(2);
    expect(histPage1.body.pagination.hasMore).toBe(true);
    expect(histPage1.body.pagination.nextCursor).toBeTruthy();
    expect(JSON.stringify(histPage1.body)).not.toContain('do-not-store');

    const histPage2 = await request(app)
      .get(
        `${base}/${serviceId}/checks?limit=2&cursor=${encodeURIComponent(histPage1.body.pagination.nextCursor as string)}`,
      )
      .set('Authorization', `Bearer ${admin.token}`);
    expect(histPage2.status).toBe(200);
    expect(histPage2.body.data).toHaveLength(2);
    const page1Ids = new Set(histPage1.body.data.map((r: { id: string }) => r.id));
    for (const row of histPage2.body.data as Array<{ id: string }>) {
      expect(page1Ids.has(row.id)).toBe(false);
    }

    const timeoutOnly = await request(app)
      .get(`${base}/${serviceId}/checks?failureCategory=TIMEOUT`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(timeoutOnly.body.data).toHaveLength(1);

    // 6. Insert synthetic INTERNAL_ERROR check and verify it is excluded from summary denominator
    await db.prisma.healthCheck.create({
      data: {
        workspaceId,
        projectId,
        environmentId: devEnvId,
        serviceId,
        configurationVersion: 1,
        executionId: `internal-err-${crypto.randomUUID()}`,
        triggerType: 'MANUAL',
        startedAt: new Date(),
        completedAt: new Date(),
        latencyMs: 0,
        httpStatusCode: null,
        outcome: 'FAILURE',
        failureCategory: 'INTERNAL_ERROR',
        safeErrorMessage: 'Synthetic monitoring infrastructure error',
      },
    });

    // Accurate health summary (3 SUCCESS, 3 FAILURE = 50%, INTERNAL_ERROR excluded, separate manual vs scheduled)
    const summary = await request(app)
      .get(`${base}/${serviceId}/health-summary`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(summary.body.data.summary.totalEligibleChecks).toBe(6);
    expect(summary.body.data.summary.successfulChecks).toBe(3);
    expect(summary.body.data.summary.failedChecks).toBe(3);
    expect(summary.body.data.summary.checkSuccessPercentage).toBe(50);
    expect(summary.body.data.summary.manual.totalChecks).toBe(6);
    expect(summary.body.data.summary.scheduled.totalChecks).toBe(0);

    // 7. Archiving preserves historical health_checks rows
    const countBeforeArchive = await db.prisma.healthCheck.count({ where: { serviceId } });
    expect(countBeforeArchive).toBe(7);
    const archiveRes = await request(app)
      .post(`${base}/${serviceId}/archive`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(archiveRes.status).toBe(200);
    const countAfterArchive = await db.prisma.healthCheck.count({ where: { serviceId } });
    expect(countAfterArchive).toBe(7);
  });

  it('rejects concurrent manual check with 409 CHECK_IN_PROGRESS and guards stale configurationVersion transitions', async () => {
    const admin = await seedUserWithToken('lock-admin');
    const { workspaceId, projectId, devEnvId } = await createWorkspaceProjectEnv(admin.token);
    const base = `/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${devEnvId}/services`;

    const created = await request(app)
      .post(base)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Lock Service',
        targetUrl: `http://127.0.0.1:${demoPort}/health`,
        timeoutMs: 1200,
        failureThreshold: 2,
        recoveryThreshold: 2,
      });
    expect(created.status).toBe(201);
    const serviceId = created.body.data.service.id as string;

    // Two concurrent checks against slow server -> one executes (TIMEOUT), second gets 409 CHECK_IN_PROGRESS
    demoMode = 'slow';
    const [resA, resB] = await Promise.all([
      request(app)
        .post(`${base}/${serviceId}/check-now`)
        .set('Authorization', `Bearer ${admin.token}`)
        .then((r) => r),
      request(app)
        .post(`${base}/${serviceId}/check-now`)
        .set('Authorization', `Bearer ${admin.token}`)
        .then((r) => r),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    const winner = resA.status === 200 ? resA : resB;
    const loser = resA.status === 409 ? resA : resB;
    expect(winner.body.data.check.failureCategory).toBe('TIMEOUT');
    expect(loser.body.error.code).toBe('CHECK_IN_PROGRESS');

    // Guard stale configurationVersion transition
    const serviceRepo = createServiceRepository();
    const appliedStale = await serviceRepo.applyHealthTransitionIfVersionMatches(db.prisma, {
      serviceId,
      workspaceId,
      expectedConfigurationVersion: 999,
      currentStatus: 'HEALTHY',
      consecutiveFailures: 0,
      consecutiveSuccesses: 1,
      lastCheckedAt: new Date(),
      lastLatencyMs: 5,
    });
    expect(appliedStale).toBe(false);
    const afterStale = await db.prisma.monitoredService.findUniqueOrThrow({
      where: { id: serviceId },
    });
    expect(afterStale.currentStatus).toBe('DEGRADED');
  });
});
