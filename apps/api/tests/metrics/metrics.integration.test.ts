import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import dotenv from 'dotenv';
import { Redis } from 'ioredis';
import pino from 'pino';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createAuthorizationService } from '../../src/authorization/authorization.service.js';
import { createDatabaseClient } from '../../src/config/database.js';
import { createJwtService } from '../../src/lib/jwt.js';
import { createAuthenticateMiddleware } from '../../src/middleware/authenticate.js';
import { createRedisCounterStore } from '../../src/middleware/rate-limit.js';
import { createRequireWorkspaceAccess } from '../../src/middleware/require-workspace-access.js';
import { createAuditController } from '../../src/modules/audit/audit.controller.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import { createEnvironmentRepository } from '../../src/modules/environments/environment.repository.js';
import { createEnvironmentService } from '../../src/modules/environments/environment.service.js';
import { createLogRepository } from '../../src/modules/logs/log.repository.js';
import { createIngestRouter } from '../../src/modules/logs/log.routes.js';
import { createLogService } from '../../src/modules/logs/log.service.js';
import { createMemberRepository } from '../../src/modules/members/member.repository.js';
import { createMemberService } from '../../src/modules/members/member.service.js';
import { DEFAULT_LATENCY_BOUNDS_MS } from '../../src/modules/metrics/metrics-math.js';
import { createMetricsRepository } from '../../src/modules/metrics/metrics.repository.js';
import {
  createMetricEventPublisher,
  createMetricsService,
} from '../../src/modules/metrics/metrics.service.js';
import { createProjectRepository } from '../../src/modules/projects/project.repository.js';
import { createProjectService } from '../../src/modules/projects/project.service.js';
import { createServiceRepository } from '../../src/modules/services/service.repository.js';
import { createServiceService } from '../../src/modules/services/service.service.js';
import { createSessionRepository } from '../../src/modules/sessions/session.repository.js';
import { createWorkspaceRepository } from '../../src/modules/workspaces/workspace.repository.js';
import { createWorkspaceRouter } from '../../src/modules/workspaces/workspace.routes.js';
import { createWorkspaceService } from '../../src/modules/workspaces/workspace.service.js';
import { attachMonitoringRealtimeServer } from '../../src/realtime/realtime.server.js';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

function getTestDbUrl(): string {
  const raw = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL missing');
  const u = new URL(raw);
  u.pathname = '/tracepilot_test';
  if (!['127.0.0.1', 'localhost'].includes(u.hostname) || u.port !== '5434') {
    throw new Error(`Refusing unsafe test DB target: ${u.hostname}:${u.port}${u.pathname}`);
  }
  return u.toString();
}

function makeHistogram(counts: Record<number, number>): number[] {
  const arr = new Array<number>(DEFAULT_LATENCY_BOUNDS_MS.length + 1).fill(0);
  for (const [k, v] of Object.entries(counts)) arr[Number(k)] = v;
  return arr;
}

describe('Phase 6 Application Metrics, Credential Scopes, Isolation & Realtime', () => {
  const dbUrl = getTestDbUrl();
  const logger = pino({ level: 'silent' });
  const db = createDatabaseClient({
    DATABASE_URL: dbUrl,
    DATABASE_POOL_MAX: 5,
    DATABASE_CONNECTION_TIMEOUT_MS: 5000,
    DATABASE_IDLE_TIMEOUT_MS: 10000,
    NODE_ENV: 'test',
  });
  const redis = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6380', {
    maxRetriesPerRequest: 2,
  });
  const rlPrefix = `tracepilot:test:metrics:${Date.now()}`;
  const stamp = `${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

  const jwtService = createJwtService({
    secret: 'test-jwt-secret-that-is-at-least-32-chars-long!!',
    issuer: 'tracepilot-api',
    audience: 'tracepilot-web',
    ttlSeconds: 900,
  });
  const auditService = createAuditService(createAuditRepository());
  const sessionRepository = createSessionRepository({ prisma: db.prisma, auditService });
  const authz = createAuthorizationService(db.prisma);
  const logRepository = createLogRepository(db.prisma);
  const logService = createLogService({ prisma: db.prisma, logRepository, auditService });
  const metricsService = createMetricsService({
    prisma: db.prisma,
    metricsRepository: createMetricsRepository(db.prisma),
    logRepository,
    eventPublisher: createMetricEventPublisher(redis, logger),
    retentionDays: 7,
    cleanupBatchSize: 2,
  });

  const rateStore = createRedisCounterStore(redis);
  const app = createApp({
    env: {
      NODE_ENV: 'test',
      corsOriginsList: ['http://127.0.0.1:5199'],
      REQUEST_BODY_LIMIT: '100kb',
    },
    logger,
    healthProviders: {
      checkDatabase: db.checkConnectivity,
      checkRedis: async () => ({ status: 'UP' as const, latencyMs: 1 }),
      checkAiService: async () => ({ status: 'DISABLED' as const, latencyMs: 0 }),
    },
    ingestRouter: createIngestRouter({
      logService,
      metricsService,
      maxBatchSize: 5,
      bodyLimit: '64kb',
      credentialRateLimiter: async (keyId) => {
        const r = await rateStore.increment(`${rlPrefix}:cred:${keyId}`, 60);
        return { allowed: r.count <= 20, retryAfterSec: Math.max(1, Math.ceil(r.ttlMs / 1000)) };
      },
    }),
    workspaceRouter: createWorkspaceRouter({
      workspaceService: createWorkspaceService({
        prisma: db.prisma,
        workspaceRepository: createWorkspaceRepository(),
        authorizationService: authz,
        auditService,
      }),
      memberService: createMemberService({
        prisma: db.prisma,
        memberRepository: createMemberRepository(),
        authorizationService: authz,
        auditService,
      }),
      projectService: createProjectService({
        prisma: db.prisma,
        projectRepository: createProjectRepository(),
        authorizationService: authz,
        auditService,
      }),
      environmentService: createEnvironmentService({
        prisma: db.prisma,
        environmentRepository: createEnvironmentRepository(),
        authorizationService: authz,
        auditService,
      }),
      serviceService: createServiceService({
        prisma: db.prisma,
        serviceRepository: createServiceRepository(),
        authorizationService: authz,
        auditService,
        policy: {
          approvedTargets: ['http://127.0.0.1:4200/health'],
          allowLoopbackTargets: true,
          isProduction: false,
        },
      }),
      logService,
      metricsService,
      auditController: createAuditController(db.prisma, auditService),
      authenticate: createAuthenticateMiddleware({ jwtService, sessionRepository }),
      requireWorkspaceAccess: createRequireWorkspaceAccess(authz),
    }),
  });

  let adminId = '';
  let viewerId = '';
  let adminToken = '';
  let viewerToken = '';
  let outsiderToken = '';
  let wsId = '';
  let projectId = '';
  let envId = '';
  let otherEnvId = '';
  let serviceId = '';
  const createdUserIds: string[] = [];

  async function seedUser(label: string) {
    const email = `metrics-${label}-${stamp}@example.com`;
    const u = await db.prisma.user.create({
      data: {
        fullName: `Metrics ${label}`,
        email,
        emailNormalized: email.toLowerCase(),
        passwordHash: 'hash',
        emailVerifiedAt: new Date(),
        status: 'ACTIVE',
      },
    });
    createdUserIds.push(u.id);
    const s = await db.prisma.session.create({
      data: { userId: u.id, expiresAt: new Date(Date.now() + 3_600_000) },
    });
    const signed = await jwtService.signAccessToken({ userId: u.id, sessionId: s.id });
    return { id: u.id, token: signed.token };
  }

  beforeAll(async () => {
    const admin = await seedUser('admin');
    const viewer = await seedUser('viewer');
    const outsider = await seedUser('outsider');
    adminId = admin.id;
    adminToken = admin.token;
    viewerId = viewer.id;
    viewerToken = viewer.token;
    outsiderToken = outsider.token;

    const ws = await db.prisma.workspace.create({
      data: {
        name: `Metrics WS ${stamp}`,
        slug: `metrics-ws-${stamp}`,
        createdById: adminId,
        members: {
          create: [
            { userId: adminId, role: 'ADMIN' },
            { userId: viewerId, role: 'VIEWER' },
          ],
        },
      },
    });
    wsId = ws.id;
    const proj = await db.prisma.project.create({
      data: {
        workspaceId: wsId,
        name: 'Metrics Proj',
        slug: `met-proj-${stamp}`,
        createdById: adminId,
      },
    });
    projectId = proj.id;
    envId = (
      await db.prisma.environment.create({
        data: { workspaceId: wsId, projectId, name: 'Dev', slug: 'dev', type: 'DEVELOPMENT' },
      })
    ).id;
    otherEnvId = (
      await db.prisma.environment.create({
        data: { workspaceId: wsId, projectId, name: 'Prod', slug: 'prod', type: 'PRODUCTION' },
      })
    ).id;
    serviceId = (
      await db.prisma.monitoredService.create({
        data: {
          workspaceId: wsId,
          projectId,
          environmentId: envId,
          name: 'Billing API',
          slug: `billing-api-${stamp}`,
          targetUrl: 'http://127.0.0.1:4200/health',
          createdById: adminId,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await db.prisma.serviceMetricInterval
      .deleteMany({ where: { workspaceId: wsId } })
      .catch(() => {});
    await db.prisma.serviceIngestionCredential
      .deleteMany({ where: { workspaceId: wsId } })
      .catch(() => {});
    await db.prisma.monitoredService.deleteMany({ where: { workspaceId: wsId } }).catch(() => {});
    await db.prisma.environment.deleteMany({ where: { workspaceId: wsId } }).catch(() => {});
    await db.prisma.project.deleteMany({ where: { workspaceId: wsId } }).catch(() => {});
    await db.prisma.auditLog.deleteMany({ where: { workspaceId: wsId } }).catch(() => {});
    await db.prisma.workspaceMember.deleteMany({ where: { workspaceId: wsId } }).catch(() => {});
    await db.prisma.workspace.deleteMany({ where: { id: wsId } }).catch(() => {});
    if (createdUserIds.length > 0) {
      await db.prisma.session
        .deleteMany({ where: { userId: { in: createdUserIds } } })
        .catch(() => {});
      await db.prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
    const keys = await redis.keys(`${rlPrefix}*`);
    if (keys.length) await redis.del(...keys);
    await db.close();
    await redis.quit();
  });

  it('enforces credential scopes, validates payloads, deduplicates, aggregates multi-instance metrics, isolates, and cleans up expired rows', async () => {
    const scope = { workspaceId: wsId, projectId, environmentId: envId, serviceId };
    const overviewPath = `/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${envId}/metrics/overview`;

    const logsOnly = await logService.createCredential(scope, adminId, 'Logs only', undefined, [
      'logs:write',
    ]);
    const combined = await logService.createCredential(
      scope,
      adminId,
      'Logs + Metrics',
      undefined,
      ['logs:write', 'metrics:write'],
    );

    const end = new Date(Date.now() - 2000);
    const start = new Date(end.getTime() - 10_000);
    const validPayload = {
      eventId: `met-1-${stamp}`,
      instanceId: 'inst-a',
      intervalStart: start.toISOString(),
      intervalEnd: end.toISOString(),
      totalRequests: 10,
      successfulRequests: 8,
      failedRequests: 2,
      status1xx: 0,
      status2xx: 8,
      status3xx: 0,
      status4xx: 1,
      status5xx: 1,
      durationSumMs: 450,
      durationCount: 10,
      durationMinMs: 10,
      durationMaxMs: 220,
      histogramBoundsMs: [...DEFAULT_LATENCY_BOUNDS_MS],
      histogramCounts: makeHistogram({ 2: 8, 5: 2 }),
      cpuPercent: 18.4,
      cpuCoreCount: 4,
      memoryRssBytes: 120_000_000,
      memoryHeapUsedBytes: 55_000_000,
      memoryHeapTotalBytes: 80_000_000,
      processUptimeSeconds: 300,
    };

    // logs:write credential MUST be rejected with 403 on /ingest/metrics
    await request(app)
      .post('/api/v1/ingest/metrics')
      .set('X-TracePilot-Key', logsOnly.secret)
      .send(validPayload)
      .expect(403);

    // Invalid inconsistent totals rejected with 400
    await request(app)
      .post('/api/v1/ingest/metrics')
      .set('X-TracePilot-Key', combined.secret)
      .send({ ...validPayload, eventId: `bad-${stamp}`, totalRequests: 99 })
      .expect(400);

    // Valid ingestion accepted
    const ok1 = await request(app)
      .post('/api/v1/ingest/metrics')
      .set('X-TracePilot-Key', combined.secret)
      .send(validPayload)
      .expect(202);
    expect(ok1.body.data).toEqual({ accepted: 1, duplicates: 0, total: 1 });

    // Duplicate eventId ignored idempotently
    const dup = await request(app)
      .post('/api/v1/ingest/metrics')
      .set('X-TracePilot-Key', combined.secret)
      .send(validPayload)
      .expect(202);
    expect(dup.body.data).toEqual({ accepted: 0, duplicates: 1, total: 1 });

    // Second instance interval
    await request(app)
      .post('/api/v1/ingest/metrics')
      .set('X-TracePilot-Key', combined.secret)
      .send({
        ...validPayload,
        eventId: `met-2-${stamp}`,
        instanceId: 'inst-b',
        totalRequests: 10,
        successfulRequests: 10,
        failedRequests: 0,
        status2xx: 10,
        status4xx: 0,
        status5xx: 0,
        durationSumMs: 150,
        durationCount: 10,
        histogramCounts: makeHistogram({ 2: 10 }),
      })
      .expect(202);

    // VIEWER can read overview & sees merged 20 requests, 5% 5xx, 30ms weighted avg latency
    const overview = await request(app)
      .get(`${overviewPath}?range=15m`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .expect(200);
    expect(overview.body.data.summary.totalRequests).toBe(20);
    expect(overview.body.data.summary.serverErrorRatePercent).toBe(5);
    expect(overview.body.data.summary.averageLatencyMs).toBe(30);
    expect(overview.body.data.instances).toHaveLength(2);

    // Instance filter narrows to 10 requests
    const instAOnly = await request(app)
      .get(`${overviewPath}?range=15m&instanceId=inst-a`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(instAOnly.body.data.summary.totalRequests).toBe(10);

    // Cross-env isolation (Prod env has 0 intervals)
    const prodRes = await request(app)
      .get(
        `/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${otherEnvId}/metrics/overview?range=15m`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(prodRes.body.data.summary.intervalCount).toBe(0);
    expect(prodRes.body.data.summary.requestsPerSecond).toBeNull();

    // Cross-workspace isolation (outsider gets 404)
    await request(app)
      .get(overviewPath)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .expect(404);

    // Retention deletes only expired intervals
    const oldStart = new Date(Date.now() - 10 * 86_400_000 - 10_000);
    const oldEnd = new Date(Date.now() - 10 * 86_400_000);
    await db.prisma.serviceMetricInterval.create({
      data: {
        workspaceId: wsId,
        projectId,
        environmentId: envId,
        serviceId,
        instanceId: 'old-inst',
        eventId: `met-old-${stamp}`,
        intervalStart: oldStart,
        intervalEnd: oldEnd,
        intervalSeconds: 10,
        ingestedAt: oldEnd,
        totalRequests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        status1xx: 0,
        status2xx: 0,
        status3xx: 0,
        status4xx: 0,
        status5xx: 0,
        durationSumMs: 0,
        durationCount: 0,
        histogramBoundsMs: [...DEFAULT_LATENCY_BOUNDS_MS],
        histogramCounts: makeHistogram({}),
      },
    });
    const cleanup = await metricsService.runRetentionCleanup();
    expect(cleanup.deletedCount).toBe(1);
  });

  it('enforces Socket.IO metrics:subscribe isolation and delivers metric events only to authorized rooms', async () => {
    const httpServer = http.createServer();
    const rt = await attachMonitoringRealtimeServer({
      httpServer,
      allowedOrigins: ['http://127.0.0.1:5199'],
      redis,
      prisma: db.prisma,
      jwtService,
      sessionRepository,
      authorizationService: authz,
      logger,
      channel: `tracepilot:test:met:rt:${stamp}`,
    });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const publisher = createMetricEventPublisher(redis, logger);
    const sockets: ClientSocket[] = [];
    const connectClient = async (token: string) => {
      const s = ioClient(`http://127.0.0.1:${port}`, {
        auth: { token },
        transports: ['websocket'],
        forceNew: true,
      });
      sockets.push(s);
      await new Promise<void>((resolve, reject) => {
        s.once('connect', () => resolve());
        s.once('connect_error', reject);
      });
      return s;
    };

    try {
      const viewerSocket = await connectClient(viewerToken);
      const outsiderSocket = await connectClient(outsiderToken);

      const outsiderAck = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
        outsiderSocket.emit(
          'metrics:subscribe',
          { workspaceId: wsId, projectId, environmentId: envId },
          resolve,
        );
      });
      expect(outsiderAck.ok).toBe(false);
      expect(outsiderAck.error).toBe('FORBIDDEN');

      const viewerAck = await new Promise<{ ok: boolean }>((resolve) => {
        viewerSocket.emit(
          'metrics:subscribe',
          { workspaceId: wsId, projectId, environmentId: envId },
          resolve,
        );
      });
      expect(viewerAck.ok).toBe(true);

      let outsiderGot = false;
      outsiderSocket.on('metrics:event', () => {
        outsiderGot = true;
      });
      const viewerEvent = new Promise<{ instanceId: string }>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('metrics:event timeout')), 4000);
        viewerSocket.once('metrics:event', (ev) => {
          clearTimeout(t);
          resolve(ev);
        });
      });

      await publisher.publishIngested([
        {
          eventId: crypto.randomUUID(),
          type: 'metric.interval.ingested',
          occurredAt: new Date().toISOString(),
          workspaceId: wsId,
          projectId,
          environmentId: envId,
          serviceId,
          instanceId: 'inst-rt',
          intervalEnd: new Date().toISOString(),
        },
      ]);

      expect((await viewerEvent).instanceId).toBe('inst-rt');
      await new Promise((r) => setTimeout(r, 150));
      expect(outsiderGot).toBe(false);
    } finally {
      for (const s of sockets) s.disconnect();
      await rt.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });
});
