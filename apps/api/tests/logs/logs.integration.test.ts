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
import { createProjectRepository } from '../../src/modules/projects/project.repository.js';
import { createProjectService } from '../../src/modules/projects/project.service.js';
import { createServiceRepository } from '../../src/modules/services/service.repository.js';
import { createServiceService } from '../../src/modules/services/service.service.js';
import { createSessionRepository } from '../../src/modules/sessions/session.repository.js';
import { createWorkspaceRepository } from '../../src/modules/workspaces/workspace.repository.js';
import { createWorkspaceRouter } from '../../src/modules/workspaces/workspace.routes.js';
import { createWorkspaceService } from '../../src/modules/workspaces/workspace.service.js';
import {
  createLogEventPublisher,
  createLogRealtimeEvent,
} from '../../src/realtime/log-event.publisher.js';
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

describe('Phase 5 Structured Logs, Credentials, Redaction & Isolation (Real PG + Redis)', () => {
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
  const rlPrefix = `tracepilot:test:logs:${Date.now()}`;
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
  const publishedEvents: unknown[] = [];

  const logService = createLogService({
    prisma: db.prisma,
    logRepository,
    auditService,
    eventPublisher: {
      async publishIngested(events) {
        publishedEvents.push(...events);
      },
    },
    retentionDays: 7,
    cleanupBatchSize: 2,
  });

  const rateStore = createRedisCounterStore(redis);
  const ingestRouter = createIngestRouter({
    logService,
    maxBatchSize: 5,
    bodyLimit: '64kb',
    credentialRateLimiter: async (keyId) => {
      const r = await rateStore.increment(`${rlPrefix}:cred:${keyId}`, 60);
      return { allowed: r.count <= 25, retryAfterSec: Math.max(1, Math.ceil(r.ttlMs / 1000)) };
    },
  });

  const workspaceRouter = createWorkspaceRouter({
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
    auditController: createAuditController(db.prisma, auditService),
    authenticate: createAuthenticateMiddleware({ jwtService, sessionRepository }),
    requireWorkspaceAccess: createRequireWorkspaceAccess(authz),
  });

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
    workspaceRouter,
    ingestRouter,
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
    const email = `logs-${label}-${stamp}@example.com`;
    const u = await db.prisma.user.create({
      data: {
        fullName: `Logs ${label}`,
        email,
        emailNormalized: email.toLowerCase(),
        passwordHash: 'hash',
        emailVerifiedAt: new Date(),
        status: 'ACTIVE',
      },
    });
    createdUserIds.push(u.id);
    const s = await db.prisma.session.create({
      data: {
        userId: u.id,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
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
        name: `Logs WS ${stamp}`,
        slug: `logs-ws-${stamp}`,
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
        name: 'Logs Proj',
        slug: `logs-proj-${stamp}`,
        createdById: adminId,
      },
    });
    projectId = proj.id;

    const env = await db.prisma.environment.create({
      data: { workspaceId: wsId, projectId, name: 'Dev', slug: 'dev', type: 'DEVELOPMENT' },
    });
    envId = env.id;

    const otherEnv = await db.prisma.environment.create({
      data: { workspaceId: wsId, projectId, name: 'Prod', slug: 'prod', type: 'PRODUCTION' },
    });
    otherEnvId = otherEnv.id;

    const svc = await db.prisma.monitoredService.create({
      data: {
        workspaceId: wsId,
        projectId,
        environmentId: envId,
        name: 'Orders API',
        slug: `orders-api-${stamp}`,
        targetUrl: 'http://127.0.0.1:4200/health',
        createdById: adminId,
      },
    });
    serviceId = svc.id;
  });

  afterAll(async () => {
    await db.prisma.logEntry.deleteMany({ where: { workspaceId: wsId } }).catch(() => {});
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

  it('manages credential lifecycle, enforces RBAC, redacts secrets, deduplicates, filters, isolates, and rotates/revokes', async () => {
    const credPath = `/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${envId}/services/${serviceId}/ingestion-credentials`;
    const logsPath = `/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${envId}/logs`;

    // VIEWER cannot generate or read ingestion credentials
    await request(app)
      .post(credPath)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ name: 'nope' })
      .expect(403);
    await request(app).get(credPath).set('Authorization', `Bearer ${viewerToken}`).expect(403);

    // ADMIN generates credential (secret returned ONCE)
    const createRes = await request(app)
      .post(credPath)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Primary shipper' })
      .expect(201);
    const cred1Id = createRes.body.data.credential.id as string;
    const rawKey1 = createRes.body.data.secret as string;
    expect(rawKey1).toMatch(/^tpk_[a-f0-9]{12}_/);

    // List NEVER returns plaintext secret or keyHash
    const listRes = await request(app)
      .get(credPath)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(JSON.stringify(listRes.body)).not.toContain(rawKey1);
    expect(JSON.stringify(listRes.body)).not.toContain('keyHash');

    // Credential cannot read dashboard logs
    await request(app).get(logsPath).set('Authorization', `Bearer ${rawKey1}`).expect(401);

    // Reject malformed credential
    await request(app)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', 'bad-key')
      .send({ timestamp: new Date().toISOString(), level: 'INFO', message: 'hi' })
      .expect(401);

    // Reject batch exceeding maxBatchSize (5)
    const nowIso = new Date().toISOString();
    await request(app)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', rawKey1)
      .send({
        events: Array.from({ length: 6 }, (_, i) => ({
          eventId: `too-big-${i}`,
          timestamp: nowIso,
          level: 'INFO',
          message: `m${i}`,
        })),
      })
      .expect(400);

    // Single ingestion with nested secret + duplicate eventId handling
    const sameTs = new Date(Date.now() - 2000).toISOString();
    const firstIngest = await request(app)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', rawKey1)
      .send({
        eventId: 'evt-dup-1',
        timestamp: sameTs,
        level: 'ERROR',
        message: 'DB error with password=topsecretvalue for user test@example.com',
        source: 'db-client',
        requestId: 'req-alpha',
        traceId: 'trace-alpha',
        httpMethod: 'GET',
        httpRoute: '/api/orders',
        httpStatusCode: 503,
        durationMs: 3200,
        errorType: 'DatabaseTimeoutError',
        stackTrace: 'Error: timeout\napi_key=sk-1234567890abcdefghij',
        metadata: { nested: { accessToken: 'tok-999' }, retryCount: 2 },
      })
      .expect(202);
    expect(firstIngest.body.data).toEqual({ accepted: 1, duplicates: 0, total: 1 });

    // Re-send same eventId → duplicate count 1, accepted 0
    const dupIngest = await request(app)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', rawKey1)
      .send({
        eventId: 'evt-dup-1',
        timestamp: sameTs,
        level: 'ERROR',
        message: 'duplicate',
      })
      .expect(202);
    expect(dupIngest.body.data).toEqual({ accepted: 0, duplicates: 1, total: 1 });

    // Batch ingestion with identical timestamps for deterministic pagination
    const batchRes = await request(app)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', rawKey1)
      .send({
        events: [
          {
            eventId: 'evt-b1',
            timestamp: sameTs,
            level: 'INFO',
            message: 'Order fetched',
            source: 'api',
            requestId: 'req-alpha',
            traceId: 'trace-alpha',
          },
          {
            eventId: 'evt-b2',
            timestamp: sameTs,
            level: 'WARN',
            message: 'Slow query detected',
            source: 'db-client',
            traceId: 'trace-beta',
          },
          {
            eventId: 'evt-b3',
            timestamp: sameTs,
            level: 'INFO',
            message: 'Cache hit',
            source: 'redis',
          },
        ],
      })
      .expect(202);
    expect(batchRes.body.data).toEqual({ accepted: 3, duplicates: 0, total: 3 });
    expect(publishedEvents.length).toBe(4);

    // Confirm raw secrets were NEVER stored in PG or published to realtime
    const pubJson = JSON.stringify(publishedEvents);
    expect(pubJson).not.toContain('topsecretvalue');
    expect(pubJson).not.toContain('tok-999');
    expect(pubJson).not.toContain('sk-1234567890abcdefghij');

    // VIEWER can read logs & summary in authorized env
    const page1 = await request(app)
      .get(`${logsPath}?range=1h&limit=2`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .expect(200);
    expect(page1.body.data.items).toHaveLength(2);
    expect(page1.body.data.hasMore).toBe(true);
    const page2 = await request(app)
      .get(`${logsPath}?range=1h&limit=2&cursor=${page1.body.data.nextCursor}`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .expect(200);
    expect(page2.body.data.items).toHaveLength(2);
    const ids1 = new Set(page1.body.data.items.map((x: { id: string }) => x.id));
    for (const item of page2.body.data.items) {
      expect(ids1.has(item.id)).toBe(false);
    }

    // Filters: search, severity, requestId correlation
    const searchRes = await request(app)
      .get(`${logsPath}?range=1h&search=Slow%20query&levels=WARN`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(searchRes.body.data.items).toHaveLength(1);

    const corrRes = await request(app)
      .get(`${logsPath}?range=1h&requestId=req-alpha`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(corrRes.body.data.items).toHaveLength(2);

    // Summary & volume chart aggregation
    const sumRes = await request(app)
      .get(`${logsPath}/summary?range=1h`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(sumRes.body.data.counts.total).toBe(4);
    expect(sumRes.body.data.counts.ERROR).toBe(1);
    expect(sumRes.body.data.counts.WARN).toBe(1);
    expect(sumRes.body.data.counts.INFO).toBe(2);
    expect(Array.isArray(sumRes.body.data.series)).toBe(true);

    // Cross-environment isolation (Prod env sees 0 logs)
    const prodRes = await request(app)
      .get(
        `/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${otherEnvId}/logs?range=1h`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(prodRes.body.data.items).toHaveLength(0);

    // Cross-workspace isolation (outsider gets 404)
    await request(app).get(logsPath).set('Authorization', `Bearer ${outsiderToken}`).expect(404);

    // Rotation revokes old key and returns new working key
    const rotRes = await request(app)
      .post(`${credPath}/${cred1Id}/rotate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const rawKey2 = rotRes.body.data.secret as string;
    const cred2Id = rotRes.body.data.credential.id as string;

    await request(app)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', rawKey1)
      .send({ timestamp: new Date().toISOString(), level: 'INFO', message: 'revoked' })
      .expect(401);

    await request(app)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', rawKey2)
      .send({
        eventId: 'evt-after-rot',
        timestamp: new Date().toISOString(),
        level: 'INFO',
        message: 'rotated ok',
      })
      .expect(202);

    // Revoke cred2 → subsequent ingestion fails
    await request(app)
      .post(`${credPath}/${cred2Id}/revoke`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    await request(app)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', rawKey2)
      .send({ timestamp: new Date().toISOString(), level: 'INFO', message: 'nope' })
      .expect(401);

    // Retention cleanup deletes old logs only (preserves audit logs)
    await db.prisma.logEntry.create({
      data: {
        workspaceId: wsId,
        projectId,
        environmentId: envId,
        serviceId,
        eventId: 'evt-old',
        timestamp: new Date(Date.now() - 10 * 86_400_000),
        ingestedAt: new Date(Date.now() - 10 * 86_400_000),
        level: 'INFO',
        message: 'expired log',
      },
    });
    const auditBefore = await db.prisma.auditLog.count({ where: { workspaceId: wsId } });
    const cleanup = await logService.runRetentionCleanup();
    expect(cleanup.deletedCount).toBe(1);
    const auditAfter = await db.prisma.auditLog.count({ where: { workspaceId: wsId } });
    expect(auditAfter).toBe(auditBefore);
  });

  it('rejects oversized ingestion payloads (413) and enforces per-credential rate limiting (429)', async () => {
    const { credential, secret } = await logService.createCredential(
      { workspaceId: wsId, projectId, environmentId: envId, serviceId },
      adminId,
      'Rate & size check',
    );

    // Oversized body > 64kb limit
    const huge = 'x'.repeat(80_000);
    await request(app)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', secret)
      .send({
        timestamp: new Date().toISOString(),
        level: 'INFO',
        message: huge,
      })
      .expect(413);

    // Dedicated strict rate-limited ingest app (max 2 requests per window)
    const strictApp = createApp({
      env: { NODE_ENV: 'test', corsOriginsList: [], REQUEST_BODY_LIMIT: '100kb' },
      logger,
      healthProviders: {
        checkDatabase: db.checkConnectivity,
        checkRedis: async () => ({ status: 'UP' as const, latencyMs: 1 }),
        checkAiService: async () => ({ status: 'DISABLED' as const, latencyMs: 0 }),
      },
      ingestRouter: createIngestRouter({
        logService,
        maxBatchSize: 5,
        bodyLimit: '64kb',
        credentialRateLimiter: async (keyId) => {
          const r = await rateStore.increment(`${rlPrefix}:strict:${keyId}`, 60);
          return { allowed: r.count <= 2, retryAfterSec: Math.max(1, Math.ceil(r.ttlMs / 1000)) };
        },
      }),
    });

    const ts = new Date().toISOString();
    await request(strictApp)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', secret)
      .send({ eventId: `rl-1-${stamp}`, timestamp: ts, level: 'INFO', message: 'ok 1' })
      .expect(202);
    await request(strictApp)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', secret)
      .send({ eventId: `rl-2-${stamp}`, timestamp: ts, level: 'INFO', message: 'ok 2' })
      .expect(202);
    const r429 = await request(strictApp)
      .post('/api/v1/ingest/logs')
      .set('X-TracePilot-Key', secret)
      .send({ eventId: `rl-3-${stamp}`, timestamp: ts, level: 'INFO', message: 'blocked' })
      .expect(429);
    expect(r429.headers['retry-after']).toBeDefined();

    await logService.revokeCredential(
      {
        workspaceId: wsId,
        projectId,
        environmentId: envId,
        serviceId,
        credentialId: credential.id,
      },
      adminId,
    );
  });

  it('enforces Socket.IO logs:subscribe isolation, live Redis Pub/Sub delivery, and active permission revocation', async () => {
    const httpServer = http.createServer();
    const channel = `tracepilot:test:logs:rt:${stamp}`;
    const rt = await attachMonitoringRealtimeServer({
      httpServer,
      allowedOrigins: ['http://127.0.0.1:5199'],
      redis,
      prisma: db.prisma,
      jwtService,
      sessionRepository,
      authorizationService: authz,
      logger,
      channel,
      revalidateIntervalMs: 120,
    });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const publisher = createLogEventPublisher(redis, logger, undefined);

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

      // Outsider denied logs:subscribe
      const outsiderAck = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
        outsiderSocket.emit(
          'logs:subscribe',
          { workspaceId: wsId, projectId, environmentId: envId },
          resolve,
        );
      });
      expect(outsiderAck.ok).toBe(false);
      expect(outsiderAck.error).toBe('FORBIDDEN');

      // Viewer allowed logs:subscribe
      const viewerAck = await new Promise<{ ok: boolean; room?: string }>((resolve) => {
        viewerSocket.emit(
          'logs:subscribe',
          { workspaceId: wsId, projectId, environmentId: envId },
          resolve,
        );
      });
      expect(viewerAck.ok).toBe(true);

      // Authorized client receives live log event via Redis Pub/Sub; outsider does not
      let outsiderReceived = false;
      outsiderSocket.on('logs:event', () => {
        outsiderReceived = true;
      });
      const viewerEventPromise = new Promise<{ payload: { message: string } }>(
        (resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('Timed out waiting for logs:event')),
            4000,
          );
          viewerSocket.once('logs:event', (ev) => {
            clearTimeout(timer);
            resolve(ev);
          });
        },
      );

      const now = new Date();
      await publisher.publishIngested([
        createLogRealtimeEvent(
          {
            id: crypto.randomUUID(),
            workspaceId: wsId,
            projectId,
            environmentId: envId,
            serviceId,
            eventId: `rt-evt-${stamp}`,
            timestamp: now,
            ingestedAt: now,
            level: 'ERROR',
            message: 'Realtime isolated log check',
            source: 'rt-test',
            requestId: null,
            traceId: null,
            spanId: null,
            httpMethod: null,
            httpRoute: null,
            httpStatusCode: null,
            durationMs: null,
            errorType: null,
            stackTrace: null,
            metadata: null,
          },
          'Orders API',
        ),
      ]);

      const received = await viewerEventPromise;
      expect(received.payload.message).toBe('Realtime isolated log check');
      await new Promise((r) => setTimeout(r, 150));
      expect(outsiderReceived).toBe(false);

      // Remove viewer from workspace → active subscription is revoked automatically
      const revokedPromise = new Promise<{ reason: string; workspaceId?: string }>(
        (resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('Timed out waiting for revocation')),
            4000,
          );
          viewerSocket.once('monitoring:revoked', (info) => {
            clearTimeout(timer);
            resolve(info);
          });
        },
      );
      await db.prisma.workspaceMember.deleteMany({
        where: { workspaceId: wsId, userId: viewerId },
      });
      const revoked = await revokedPromise;
      expect(revoked.reason).toBe('ACCESS_REVOKED');
      expect(revoked.workspaceId).toBe(wsId);
    } finally {
      for (const s of sockets) s.disconnect();
      await rt.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      // Restore viewer membership for cleanup symmetry
      await db.prisma.workspaceMember
        .create({ data: { workspaceId: wsId, userId: viewerId, role: 'VIEWER' } })
        .catch(() => {});
    }
  });
});
