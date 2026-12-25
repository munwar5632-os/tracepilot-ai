import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createAuthorizationService } from '../../src/authorization/authorization.service.js';
import { createDatabaseClient } from '../../src/config/database.js';
import { createJwtService } from '../../src/lib/jwt.js';
import { createAuthenticateMiddleware } from '../../src/middleware/authenticate.js';
import { createRequireWorkspaceAccess } from '../../src/middleware/require-workspace-access.js';
import { createAuditController } from '../../src/modules/audit/audit.controller.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import { createEnvironmentRepository } from '../../src/modules/environments/environment.repository.js';
import { createEnvironmentService } from '../../src/modules/environments/environment.service.js';
import { createIncidentService } from '../../src/modules/incidents/incident.service.js';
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

describe('Phase 7 Incidents, Rules, State Machine & Evaluation Integration (Real PG)', () => {
  const logger = pino({ level: 'silent' });
  const db = createDatabaseClient({
    DATABASE_URL: getTestDbUrl(),
    DATABASE_POOL_MAX: 5,
    DATABASE_CONNECTION_TIMEOUT_MS: 5000,
    DATABASE_IDLE_TIMEOUT_MS: 10000,
    NODE_ENV: 'test',
  });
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
  const incidentService = createIncidentService({ prisma: db.prisma, auditService });

  const app = createApp({
    env: { NODE_ENV: 'test', corsOriginsList: [], REQUEST_BODY_LIMIT: '100kb' },
    logger,
    healthProviders: {
      checkDatabase: db.checkConnectivity,
      checkRedis: async () => ({ status: 'UP' as const, latencyMs: 1 }),
      checkAiService: async () => ({ status: 'DISABLED' as const, latencyMs: 0 }),
    },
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
      incidentService,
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
  let serviceId = '';
  const createdUserIds: string[] = [];

  async function seedUser(label: string) {
    const email = `inc-${label}-${stamp}@example.com`;
    const u = await db.prisma.user.create({
      data: {
        fullName: `Inc ${label}`,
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
    return {
      id: u.id,
      token: (await jwtService.signAccessToken({ userId: u.id, sessionId: s.id })).token,
    };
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
        name: `Inc WS ${stamp}`,
        slug: `inc-ws-${stamp}`,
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
    projectId = (
      await db.prisma.project.create({
        data: {
          workspaceId: wsId,
          name: 'Inc Proj',
          slug: `inc-proj-${stamp}`,
          createdById: adminId,
        },
      })
    ).id;
    envId = (
      await db.prisma.environment.create({
        data: { workspaceId: wsId, projectId, name: 'Dev', slug: 'dev', type: 'DEVELOPMENT' },
      })
    ).id;
    serviceId = (
      await db.prisma.monitoredService.create({
        data: {
          workspaceId: wsId,
          projectId,
          environmentId: envId,
          name: 'Payments API',
          slug: `payments-api-${stamp}`,
          targetUrl: 'http://127.0.0.1:4200/health',
          currentStatus: 'DOWN',
          isEnabled: true,
          createdById: adminId,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await db.prisma.incidentTimelineEvent
      .deleteMany({ where: { workspaceId: wsId } })
      .catch(() => {});
    await db.prisma.incident.deleteMany({ where: { workspaceId: wsId } }).catch(() => {});
    await db.prisma.incidentRuleEvaluationState
      .deleteMany({ where: { workspaceId: wsId } })
      .catch(() => {});
    await db.prisma.incidentRule.deleteMany({ where: { workspaceId: wsId } }).catch(() => {});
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
    await db.close();
  });

  it('enforces rule RBAC, service overrides, state transitions, optimistic concurrency, auto-open and auto-resolve', async () => {
    const base = `/api/v1/workspaces/${wsId}/projects/${projectId}/environments/${envId}`;

    // VIEWER can read rules & incidents, cannot mutate rules or incidents
    await request(app)
      .get(`${base}/incident-rules`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .expect(200);
    await request(app)
      .put(`${base}/incident-rules`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({
        ruleType: 'SERVICE_DOWN',
        isEnabled: false,
        severity: 'CRITICAL',
        thresholdValue: 1,
        evaluationWindowSeconds: 60,
        minSampleSize: 1,
        consecutiveTriggerWindows: 1,
        consecutiveRecoveryWindows: 1,
        cooldownSeconds: 60,
      })
      .expect(403);
    await request(app)
      .post(`${base}/incidents`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ serviceId, title: 'Nope', severity: 'LOW' })
      .expect(403);

    // Outsider denied (404)
    await request(app)
      .get(`${base}/incidents`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .expect(404);

    // ADMIN configures service override for SERVICE_DOWN
    await request(app)
      .put(`${base}/incident-rules`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        serviceId,
        ruleType: 'SERVICE_DOWN',
        isEnabled: true,
        severity: 'CRITICAL',
        thresholdValue: 1,
        evaluationWindowSeconds: 60,
        minSampleSize: 1,
        consecutiveTriggerWindows: 1,
        consecutiveRecoveryWindows: 1,
        cooldownSeconds: 0,
      })
      .expect(200);

    const rulesRes = await request(app)
      .get(`${base}/incident-rules?serviceId=${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const downRule = rulesRes.body.data.rules.find(
      (r: { ruleType: string }) => r.ruleType === 'SERVICE_DOWN',
    );
    expect(downRule.source).toBe('SERVICE_OVERRIDE');

    // Auto-evaluation opens SERVICE_DOWN incident once; repeat same window is idempotent
    const evalT1 = new Date('2026-12-21T05:10:00.000Z');
    const r1 = await incidentService.evaluateEnvironment(
      { workspaceId: wsId, projectId, environmentId: envId },
      evalT1,
    );
    expect(r1.opened).toBe(1);
    const r1Dup = await incidentService.evaluateEnvironment(
      { workspaceId: wsId, projectId, environmentId: envId },
      evalT1,
    );
    expect(r1Dup.opened).toBe(0);

    const listRes = await request(app)
      .get(`${base}/incidents`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(listRes.body.data.items).toHaveLength(1);
    const incId = listRes.body.data.items[0].id as string;

    // Acknowledge → optimistic concurrency conflict check → Investigate → Comment → Severity → Assign
    const ackRes = await request(app)
      .post(`${base}/incidents/${incId}/acknowledge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expectedVersion: 1, comment: 'On it' })
      .expect(200);
    expect(ackRes.body.data.incident.status).toBe('ACKNOWLEDGED');

    // Stale version rejected with 409
    await request(app)
      .post(`${base}/incidents/${incId}/investigate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expectedVersion: 1 })
      .expect(409);

    await request(app)
      .post(`${base}/incidents/${incId}/investigate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ expectedVersion: 2 })
      .expect(200);
    await request(app)
      .post(`${base}/incidents/${incId}/comments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ comment: 'Checking database connection pool.' })
      .expect(201);

    // Recovery auto-resolves even after ACKNOWLEDGED/INVESTIGATING
    await db.prisma.monitoredService.update({
      where: { id: serviceId },
      data: { currentStatus: 'HEALTHY' },
    });
    const evalT2 = new Date('2026-12-21T05:12:00.000Z');
    const r2 = await incidentService.evaluateEnvironment(
      { workspaceId: wsId, projectId, environmentId: envId },
      evalT2,
    );
    expect(r2.resolved).toBe(1);

    // Detail preserves full timeline history; invalid transition RESOLVED -> ACKNOWLEDGED rejected
    const detail = await request(app)
      .get(`${base}/incidents/${incId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detail.body.data.incident.status).toBe('RESOLVED');
    expect(detail.body.data.incident.timelineEvents.length).toBeGreaterThanOrEqual(5);

    await request(app)
      .post(`${base}/incidents/${incId}/acknowledge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(409);

    // Reopen works cleanly
    await request(app)
      .post(`${base}/incidents/${incId}/reopen`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ comment: 'Regression seen' })
      .expect(200);
  });
});
