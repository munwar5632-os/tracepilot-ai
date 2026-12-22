import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Redis } from 'ioredis';
import pg from 'pg';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Queue } from 'bullmq';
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
import { createMonitoringDispatcher } from '../../../worker/src/monitoring/monitoring.dispatcher.js';
import { createMonitoringProcessor } from '../../../worker/src/monitoring/monitoring.processor.js';
import { createMonitoringRepository } from '../../../worker/src/monitoring/monitoring.repository.js';
import {
  runRetentionCleanup,
  startMonitoringRuntime,
} from '../../../worker/src/monitoring/monitoring.scheduler.js';
import type { MonitoringWorkerConfig } from '../../../worker/src/monitoring/monitoring.config.js';
import type { ScheduledCheckJobPayload } from '../../../worker/src/monitoring/monitoring.types.js';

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

describe('Phase 4B Continuous Scheduling, Worker Reliability, Statistics & Retention (Real PG + Redis + BullMQ)', () => {
  const testDbUrl = resolveTestDatabaseUrl();
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6380';
  const jwtSecret = crypto.randomBytes(32).toString('hex');
  const runSuffix = `${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const bullmqPrefix = `tp-sched-test-${runSuffix}`;
  const lockPrefix = `tp:sched:test:${runSuffix}`;
  const logger = pino({ level: 'silent' });

  let demoServer: http.Server;
  let demoPort = 0;
  let demoMode: 'healthy' | 'unhealthy' | 'slow' = 'healthy';

  let db: ReturnType<typeof createDatabaseClient>;
  let pool: pg.Pool;
  let redis: Redis;
  let workerRedis: Redis;
  let queueRedis: Redis;
  let jwtService: ReturnType<typeof createJwtService>;
  let app: ReturnType<typeof createApp>;
  let workerConfig: MonitoringWorkerConfig;
  let monitoringRepo: ReturnType<typeof createMonitoringRepository>;
  const createdWorkspaceIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    demoServer = http.createServer((req, res) => {
      if (req.url === '/health' || req.url === '/readyz') {
        if (demoMode === 'unhealthy') {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'unhealthy' }));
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

    const approvedTargets = `http://127.0.0.1:${demoPort}/health,http://127.0.0.1:${demoPort}/readyz`;
    const env = parseApiEnv({
      NODE_ENV: 'test',
      DATABASE_URL: testDbUrl,
      REDIS_URL: redisUrl,
      JWT_ACCESS_SECRET: jwtSecret,
      MONITORING_APPROVED_TARGETS: approvedTargets,
      MONITORING_ALLOW_LOOPBACK_TARGETS: 'true',
      MONITORING_CHECK_COOLDOWN_SEC: '1',
    });

    db = createDatabaseClient(env);
    pool = new pg.Pool({ connectionString: testDbUrl, max: 5 });
    redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
    workerRedis = new Redis(redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: true });
    queueRedis = new Redis(redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: true });
    monitoringRepo = createMonitoringRepository(pool);

    workerConfig = {
      enabled: true,
      dispatchIntervalMs: 60_000,
      workerConcurrency: 2,
      batchSize: 10,
      queueName: `hc-test-${runSuffix}`,
      controlQueueName: `hc-ctrl-test-${runSuffix}`,
      jobAttempts: 2,
      jobRetryDelayMs: 200,
      lockTtlMs: 10_000,
      lockPrefix,
      retentionDays: 30,
      cleanupBatchSize: 2,
      retentionIntervalMs: 3600_000,
      maxResponseBytes: 4096,
      dispatchLeaseMs: 10_000,
      heartbeatTtlSec: 60,
      policy: {
        approvedTargets: env.monitoringApprovedTargetsList,
        allowLoopbackTargets: true,
        isProduction: false,
      },
      bullmqPrefix,
    };

    jwtService = createJwtService({
      secret: env.JWT_ACCESS_SECRET,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      ttlSeconds: 900,
    });

    const auditService = createAuditService(createAuditRepository());
    const sessionRepository = createSessionRepository({ prisma: db.prisma, auditService });
    const authorizationService = createAuthorizationService(db.prisma);
    const serviceRepository = createServiceRepository();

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
      serviceService: createServiceService({
        prisma: db.prisma,
        serviceRepository,
        authorizationService,
        auditService,
        policy: workerConfig.policy,
      }),
      healthCheckService: createHealthCheckService({
        prisma: db.prisma,
        redis,
        serviceRepository,
        healthCheckRepository: createHealthCheckRepository(),
        auditService,
        policy: workerConfig.policy,
        cooldownSec: 1,
        maxResponseBytes: 4096,
        keyPrefix: lockPrefix,
      }),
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
    for (const wsId of createdWorkspaceIds) {
      await pool.query(`DELETE FROM service_monitoring_windows WHERE workspace_id = $1`, [wsId]);
      await pool.query(`DELETE FROM health_checks WHERE workspace_id = $1`, [wsId]);
      await pool.query(`DELETE FROM monitored_services WHERE workspace_id = $1`, [wsId]);
      await pool.query(`DELETE FROM audit_logs WHERE workspace_id = $1`, [wsId]);
      await pool.query(`DELETE FROM environments WHERE workspace_id = $1`, [wsId]);
      await pool.query(`DELETE FROM projects WHERE workspace_id = $1`, [wsId]);
      await pool.query(`DELETE FROM workspace_members WHERE workspace_id = $1`, [wsId]);
      await pool.query(`DELETE FROM workspaces WHERE id = $1`, [wsId]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(
        `DELETE FROM refresh_tokens WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ANY($1::uuid[]))`,
        [createdUserIds],
      );
      await pool.query(`DELETE FROM sessions WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }

    for (const pattern of [`${lockPrefix}*`, `${bullmqPrefix}:*`]) {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
        cursor = next;
        if (keys.length > 0) await redis.del(...keys);
      } while (cursor !== '0');
    }

    await new Promise<void>((resolve, reject) => {
      demoServer.close((err) => (err ? reject(err) : resolve()));
    });
    await Promise.allSettled([
      db.close(),
      pool.end(),
      redis.quit(),
      workerRedis.quit(),
      queueRedis.quit(),
    ]);
  });

  async function seedUser(label: string) {
    const email = `sched-${label}-${crypto.randomBytes(3).toString('hex')}@tracepilot.test`;
    const user = await db.prisma.user.create({
      data: {
        fullName: `Sched ${label}`,
        email,
        emailNormalized: email.toLowerCase(),
        passwordHash: 'not-used',
        emailVerifiedAt: new Date(),
      },
    });
    createdUserIds.push(user.id);
    const session = await db.prisma.session.create({
      data: { userId: user.id, expiresAt: new Date(Date.now() + 86400_000) },
    });
    const signed = await jwtService.signAccessToken({ userId: user.id, sessionId: session.id });
    return { user, token: signed.token };
  }

  async function createScope(adminToken: string) {
    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `SchedWS-${crypto.randomBytes(2).toString('hex')}` });
    const workspaceId = wsRes.body.data.workspace.id as string;
    createdWorkspaceIds.push(workspaceId);

    const projRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Sched Project' });
    const projectId = projRes.body.data.project.id as string;

    const envsRes = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments`)
      .set('Authorization', `Bearer ${adminToken}`);
    const envId = envsRes.body.data[0].id as string;

    return {
      workspaceId,
      projectId,
      envId,
      base: `/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${envId}/services`,
    };
  }

  it('registers idempotent BullMQ Job Schedulers and survives restart without duplicate schedulers', async () => {
    const rt1 = await startMonitoringRuntime({
      pool,
      workerRedisConn: workerRedis,
      queueRedisConn: queueRedis,
      config: workerConfig,
      logger,
    });
    const schedulers1 = await rt1.controlQueue.getJobSchedulers();
    expect(schedulers1.length).toBe(2);
    await rt1.close();

    // Restart with fresh Redis connections for workers
    const w2 = new Redis(redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: true });
    const q2 = new Redis(redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: true });
    try {
      const rt2 = await startMonitoringRuntime({
        pool,
        workerRedisConn: w2,
        queueRedisConn: q2,
        config: workerConfig,
        logger,
      });
      const schedulers2 = await rt2.controlQueue.getJobSchedulers();
      expect(schedulers2.length).toBe(2);
      await rt2.close();
    } finally {
      await Promise.allSettled([w2.quit(), q2.quit()]);
    }
  });

  it('claims only active, enabled, due services, excludes paused/archived/archived-parent, and recovers on failed enqueue', async () => {
    const admin = await seedUser('claim');
    const scope = await createScope(admin.token);

    const createSvc = async (name: string) => {
      const res = await request(app)
        .post(scope.base)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          name,
          targetUrl: `http://127.0.0.1:${demoPort}/health`,
          checkIntervalSeconds: 15,
          timeoutMs: 1000,
        });
      expect(res.status).toBe(201);
      return res.body.data.service.id as string;
    };

    const activeSvcId = await createSvc('Active Due');
    const pausedSvcId = await createSvc('Paused Excl');
    const archivedSvcId = await createSvc('Archived Excl');

    await request(app)
      .post(`${scope.base}/${pausedSvcId}/pause`)
      .set('Authorization', `Bearer ${admin.token}`);
    await request(app)
      .post(`${scope.base}/${archivedSvcId}/archive`)
      .set('Authorization', `Bearer ${admin.token}`);

    // Archived parent project service must be excluded
    const archProjScope = await createScope(admin.token);
    const archProjRes = await request(app)
      .post(archProjScope.base)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'ArchParent Svc', targetUrl: `http://127.0.0.1:${demoPort}/health` });
    const archProjSvcId = archProjRes.body.data.service.id as string;
    await request(app)
      .post(
        `/api/v1/workspaces/${archProjScope.workspaceId}/projects/${archProjScope.projectId}/archive`,
      )
      .set('Authorization', `Bearer ${admin.token}`);

    // Make activeSvc clearly due (missed 3 slots to test coalescing)
    const past = new Date(Date.now() - 50_000);
    await pool.query(`UPDATE monitored_services SET next_check_at = $2 WHERE id = $1`, [
      activeSvcId,
      past,
    ]);

    const fakeQueue = {
      getJob: async () => null,
      add: async () => {
        throw new Error('simulated redis outage');
      },
    } as unknown as Queue<ScheduledCheckJobPayload>;

    // Failed enqueue releases lease instead of silently losing the check
    const failingDispatch = createMonitoringDispatcher({
      repository: monitoringRepo,
      probeQueue: fakeQueue,
      redis,
      config: { ...workerConfig, batchSize: 1 },
      logger,
    });
    const failResult = await failingDispatch();
    expect(failResult.releasedOnError).toBe(1);
    const afterFail = await pool.query(
      `SELECT scheduling_lease_until FROM monitored_services WHERE id = $1`,
      [activeSvcId],
    );
    expect(afterFail.rows[0].scheduling_lease_until).toBeNull();

    // Now dispatch succeeds and coalesces missed slots without flood
    const addedJobs: Array<{
      name: string;
      data: ScheduledCheckJobPayload;
      opts: { jobId?: string };
    }> = [];
    const okQueue = {
      getJob: async () => null,
      add: async (name: string, data: ScheduledCheckJobPayload, opts: { jobId?: string }) => {
        addedJobs.push({ name, data, opts });
      },
    } as unknown as Queue<ScheduledCheckJobPayload>;

    const okDispatch = createMonitoringDispatcher({
      repository: monitoringRepo,
      probeQueue: okQueue,
      redis,
      config: workerConfig,
      logger,
    });
    const okResult = await okDispatch();
    expect(okResult.dispatched).toBe(1);
    expect(okResult.missedSlotsCoalesced).toBeGreaterThanOrEqual(2);
    expect(addedJobs).toHaveLength(1);
    expect(addedJobs[0]!.data.serviceId).toBe(activeSvcId);
    expect(addedJobs[0]!.data.serviceId).not.toBe(pausedSvcId);
    expect(addedJobs[0]!.data.serviceId).not.toBe(archivedSvcId);
    expect(addedJobs[0]!.data.serviceId).not.toBe(archProjSvcId);
    expect(addedJobs[0]!.opts.jobId).not.toContain(':');
    // Minimal payload guarantee: no targetUrl in job payload
    expect(Object.keys(addedJobs[0]!.data)).toEqual([
      'serviceId',
      'configurationVersion',
      'scheduledAt',
      'executionId',
    ]);
  });

  it('executes scheduled probes (SUCCESS, 503, TIMEOUT), deduplicates redeliveries, rejects stale configs, and prevents lock collisions', async () => {
    const admin = await seedUser('worker');
    const scope = await createScope(admin.token);

    const svcRes = await request(app)
      .post(scope.base)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Worker Probe Svc',
        targetUrl: `http://127.0.0.1:${demoPort}/health`,
        checkIntervalSeconds: 15,
        timeoutMs: 1000,
        failureThreshold: 2,
        recoveryThreshold: 2,
      });
    const serviceId = svcRes.body.data.service.id as string;

    const processor = createMonitoringProcessor({
      repository: monitoringRepo,
      redis,
      config: workerConfig,
      logger,
    });

    const makeJob = (execId: string, configVersion = 1) =>
      ({
        id: execId,
        data: {
          serviceId,
          configurationVersion: configVersion,
          scheduledAt: new Date(Date.now() - 200).toISOString(),
          executionId: execId,
        },
      }) as Parameters<typeof processor>[0];

    // 1. Healthy probe -> HEALTHY
    const exec1 = `sched-${serviceId}-1-1001`;
    const r1 = await processor(makeJob(exec1));
    expect(r1.status).toBe('completed');
    expect(r1.outcome).toBe('SUCCESS');
    expect(r1.nextServiceStatus).toBe('HEALTHY');

    // 2. Redelivery of same executionId -> skipped_duplicate, counters untouched
    const dup = await processor(makeJob(exec1));
    expect(dup.status).toBe('skipped_duplicate');

    // 3. Stale configurationVersion -> skipped_stale
    const stale = await processor(makeJob(`sched-${serviceId}-99-1002`, 99));
    expect(stale.status).toBe('skipped_stale');

    // 4. Target HTTP 503 completes normally as FAILURE (NOT thrown as queue retry error)
    demoMode = 'unhealthy';
    const r2 = await processor(makeJob(`sched-${serviceId}-1-1003`));
    expect(r2.status).toBe('completed');
    expect(r2.outcome).toBe('FAILURE');
    expect(r2.httpStatusCode).toBe(503);
    expect(r2.failureCategory).toBe('UNEXPECTED_STATUS');
    expect(r2.nextServiceStatus).toBe('DEGRADED');

    // 5. Timeout completes normally -> DOWN
    demoMode = 'slow';
    const r3 = await processor(makeJob(`sched-${serviceId}-1-1004`));
    expect(r3.status).toBe('completed');
    expect(r3.failureCategory).toBe('TIMEOUT');
    expect(r3.nextServiceStatus).toBe('DOWN');

    // 6. Manual lock contention -> processor throws retryable contention error
    const lockKey = `${lockPrefix}:lock:${serviceId}`;
    await redis.set(lockKey, 'manual-owner', 'EX', 10);
    await expect(processor(makeJob(`sched-${serviceId}-1-1005`))).rejects.toThrow(
      'CHECK_LOCK_CONTENDED',
    );
    await redis.del(lockKey);

    // Confirm latest-check endpoint returns the timeout check
    const latest = await request(app)
      .get(`${scope.base}/${serviceId}/latest-check`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(latest.status).toBe(200);
    expect(latest.body.data.check.failureCategory).toBe('TIMEOUT');
    expect(latest.body.data.check.triggerType).toBe('SCHEDULED');
  });

  it('computes accurate statistics, percentiles, coverage, time-series buckets, isolation, and bounded retention cleanup', async () => {
    const admin = await seedUser('stats');
    const outsider = await seedUser('outsider');
    const scope = await createScope(admin.token);

    const svcRes = await request(app)
      .post(scope.base)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Stats Svc',
        targetUrl: `http://127.0.0.1:${demoPort}/health`,
        checkIntervalSeconds: 60,
        timeoutMs: 1000,
      });
    const serviceId = svcRes.body.data.service.id as string;

    // Empty dataset returns null percentages & hasSufficientData: false
    const emptyStats = await request(app)
      .get(`${scope.base}/${serviceId}/statistics?range=1h`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(emptyStats.status).toBe(200);
    expect(emptyStats.body.data.statistics.scheduledSuccessPercentage).toBeNull();
    expect(emptyStats.body.data.statistics.hasSufficientData).toBe(false);

    // Unauthorized outsider gets 404
    const outRes = await request(app)
      .get(`${scope.base}/${serviceId}/statistics?range=1h`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(outRes.status).toBe(404);

    // Seed controlled checks: 4 scheduled eligible (latencies 10, 20, 30, 100; 3 SUCCESS, 1 FAILURE)
    // + 1 MANUAL (must be excluded) + 1 INTERNAL_ERROR (must be excluded)
    const now = Date.now();
    const baseCreated = new Date(now - 5 * 60_000);
    await pool.query(`UPDATE monitored_services SET created_at = $2 WHERE id = $1`, [
      serviceId,
      baseCreated,
    ]);
    await pool.query(
      `UPDATE service_monitoring_windows SET started_at = $2 WHERE service_id = $1`,
      [serviceId, baseCreated],
    );

    const insertCheck = async (opts: {
      trigger: 'MANUAL' | 'SCHEDULED';
      outcome: 'SUCCESS' | 'FAILURE';
      category: string | null;
      latency: number;
      offsetMs: number;
    }) => {
      const started = new Date(now - opts.offsetMs);
      const completed = new Date(started.getTime() + opts.latency);
      await pool.query(
        `INSERT INTO health_checks (
           workspace_id, project_id, environment_id, service_id, configuration_version,
           execution_id, trigger_type, scheduled_at, started_at, completed_at,
           latency_ms, http_status_code, outcome, failure_category
         ) VALUES ($1,$2,$3,$4,1,$5,$6,$7,$7,$8,$9,$10,$11,$12)`,
        [
          scope.workspaceId,
          scope.projectId,
          scope.envId,
          serviceId,
          `stat-${crypto.randomUUID()}`,
          opts.trigger,
          started,
          completed,
          opts.latency,
          opts.outcome === 'SUCCESS' ? 200 : 503,
          opts.outcome,
          opts.category,
        ],
      );
    };

    await insertCheck({
      trigger: 'SCHEDULED',
      outcome: 'SUCCESS',
      category: null,
      latency: 10,
      offsetMs: 240_000,
    });
    await insertCheck({
      trigger: 'SCHEDULED',
      outcome: 'SUCCESS',
      category: null,
      latency: 20,
      offsetMs: 180_000,
    });
    await insertCheck({
      trigger: 'SCHEDULED',
      outcome: 'SUCCESS',
      category: null,
      latency: 30,
      offsetMs: 120_000,
    });
    await insertCheck({
      trigger: 'SCHEDULED',
      outcome: 'FAILURE',
      category: 'UNEXPECTED_STATUS',
      latency: 100,
      offsetMs: 60_000,
    });
    await insertCheck({
      trigger: 'MANUAL',
      outcome: 'FAILURE',
      category: 'TIMEOUT',
      latency: 999,
      offsetMs: 30_000,
    });
    await insertCheck({
      trigger: 'SCHEDULED',
      outcome: 'FAILURE',
      category: 'INTERNAL_ERROR',
      latency: 888,
      offsetMs: 20_000,
    });

    const statsRes = await request(app)
      .get(`${scope.base}/${serviceId}/statistics?range=1h`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(statsRes.status).toBe(200);
    const st = statsRes.body.data.statistics;
    expect(st.totalCompletedChecks).toBe(4);
    expect(st.successfulChecks).toBe(3);
    expect(st.failedChecks).toBe(1);
    expect(st.scheduledSuccessPercentage).toBe(75);
    expect(st.averageLatencyMs).toBe(40);
    expect(st.minLatencyMs).toBe(10);
    expect(st.maxLatencyMs).toBe(100);
    expect(st.p50LatencyMs).toBe(25);
    expect(st.p95LatencyMs).toBeGreaterThanOrEqual(80);
    expect(st.p99LatencyMs).toBeGreaterThanOrEqual(90);
    expect(st.totalExpectedChecks).toBeGreaterThanOrEqual(4);
    expect(st.monitoringCoveragePercentage).not.toBeNull();

    // Time-series endpoint returns gap-free buckets with null latency for empty buckets
    const tsRes = await request(app)
      .get(`${scope.base}/${serviceId}/timeseries?range=1h&bucket=15m`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(tsRes.status).toBe(200);
    const buckets = tsRes.body.data.timeseries.buckets as Array<{
      totalChecks: number;
      averageLatencyMs: number | null;
      monitoringCoverage: boolean;
    }>;
    expect(buckets.length).toBeGreaterThanOrEqual(4);
    expect(
      buckets.some(
        (b) => b.totalChecks === 0 && b.averageLatencyMs === null && !b.monitoringCoverage,
      ),
    ).toBe(true);
    expect(
      buckets.some((b) => b.totalChecks > 0 && b.averageLatencyMs !== null && b.monitoringCoverage),
    ).toBe(true);

    // Invalid range+bucket combo (>360 buckets) rejected with 400
    const badTs = await request(app)
      .get(`${scope.base}/${serviceId}/timeseries?range=30d&bucket=1m`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(badTs.status).toBe(400);

    // Retention cleanup: insert 3 expired rows (45 days old), delete in bounded batchSize=2, preserve recent rows & service
    for (let i = 0; i < 3; i++) {
      await insertCheck({
        trigger: 'SCHEDULED',
        outcome: 'SUCCESS',
        category: null,
        latency: 15,
        offsetMs: 45 * 86_400_000 + i * 1000,
      });
    }

    await expect(
      runRetentionCleanup({
        repository: monitoringRepo,
        retentionDays: 0,
        batchSize: 10,
        logger,
      }),
    ).rejects.toThrow('Invalid MONITORING_RETENTION_DAYS');

    const cleanup = await runRetentionCleanup({
      repository: monitoringRepo,
      retentionDays: 30,
      batchSize: 2,
      logger,
    });
    expect(cleanup.deletedCount).toBe(3);
    expect(cleanup.batches).toBe(2);

    // Recent 6 rows & service record preserved
    const remain = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM health_checks WHERE service_id = $1`,
      [serviceId],
    );
    expect(remain.rows[0].cnt).toBe(6);
  });
});
