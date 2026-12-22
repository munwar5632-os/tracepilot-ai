import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createIpRateLimiter, createRedisCounterStore } from '../../src/middleware/rate-limit.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import { createProjectRepository } from '../../src/modules/projects/project.repository.js';
import { createProjectService } from '../../src/modules/projects/project.service.js';
import { createAuthorizationService } from '../../src/authorization/authorization.service.js';
import { createWorkspaceRepository } from '../../src/modules/workspaces/workspace.repository.js';
import { createWorkspaceService } from '../../src/modules/workspaces/workspace.service.js';
import {
  buildWorkspaceTestApp,
  createTestDb,
  seedVerifiedUserWithSession,
  seedWorkspaceWithMember,
  type FixtureUser,
} from '../helpers/workspace-test-app.js';

describe('Phase 2E Workspaces, Projects, Environments, Rollbacks & Isolation (Real PG)', () => {
  const { pool, prisma } = createTestDb();
  const { app, jwtService } = buildWorkspaceTestApp({ prisma });

  let userA: FixtureUser; // ADMIN in Workspace A
  let userB: FixtureUser; // DEVELOPER in Workspace A
  let userC: FixtureUser; // VIEWER in Workspace A
  let userD: FixtureUser; // ADMIN in Workspace B
  let wsAId: string;
  let wsBId: string;

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`;
  });

  beforeEach(async () => {
    await prisma.$executeRaw`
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
      RESTART IDENTITY CASCADE
    `;

    userA = await seedVerifiedUserWithSession(prisma, jwtService, { label: 'ws-a-admin' });
    userB = await seedVerifiedUserWithSession(prisma, jwtService, { label: 'ws-a-dev' });
    userC = await seedVerifiedUserWithSession(prisma, jwtService, { label: 'ws-a-viewer' });
    userD = await seedVerifiedUserWithSession(prisma, jwtService, { label: 'ws-b-admin' });

    wsAId = (await seedWorkspaceWithMember(prisma, userA.id, 'Alpha Corp')).workspace.id;
    wsBId = (await seedWorkspaceWithMember(prisma, userD.id, 'Beta Corp')).workspace.id;

    await prisma.workspaceMember.create({
      data: { workspaceId: wsAId, userId: userB.id, role: 'DEVELOPER' },
    });
    await prisma.workspaceMember.create({
      data: { workspaceId: wsAId, userId: userC.id, role: 'VIEWER' },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await pool.end();
  });

  it('9-12, 16-17, 53. lists only own workspaces, creates with ADMIN & unique slug, rejects mass assignment, archives cleanly', async () => {
    // 9. User A sees only Alpha Corp (not Beta Corp)
    const listA = await request(app)
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(200);
    expect(listA.body.data).toHaveLength(1);
    expect(listA.body.data[0].id).toBe(wsAId);

    // 10, 12. Create two workspaces with the same name -> distinct unique slugs + ADMIN membership
    const c1 = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ name: 'Platform Team' })
      .expect(201);
    const c2 = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ name: 'Platform Team' })
      .expect(201);
    expect(c1.body.data.workspace.role).toBe('ADMIN');
    expect(c1.body.data.workspace.slug).not.toBe(c2.body.data.workspace.slug);

    // 53. Mass-assignment rejected (strict Zod)
    await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ name: 'Injected', createdById: userD.id, role: 'ADMIN' })
      .expect(400);

    // 16. Unauthorized workspace returns 404 (never 403)
    await request(app)
      .get(`/api/v1/workspaces/${wsBId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(404);

    // 17. Archive workspace -> disappears from active listing & returns 404 on detail/child routes
    const createdId = c1.body.data.workspace.id as string;
    await request(app)
      .post(`/api/v1/workspaces/${createdId}/archive`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(200);
    await request(app)
      .get(`/api/v1/workspaces/${createdId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(404);
    await request(app)
      .get(`/api/v1/workspaces/${createdId}/projects`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(404);
  });

  it('11. rolls back workspace creation atomically if membership creation fails', async () => {
    const failingWorkspaceRepo = {
      ...createWorkspaceRepository(),
      async addMember() {
        throw new Error('SIMULATED_MEMBER_FAILURE');
      },
    };
    const svc = createWorkspaceService({
      prisma,
      workspaceRepository: failingWorkspaceRepo,
      authorizationService: createAuthorizationService(prisma),
      auditService: createAuditService(createAuditRepository()),
    });

    await expect(
      svc.createWorkspace({
        userId: userA.id,
        name: 'Should Rollback',
        requestId: 'ws-rollback-test',
      }),
    ).rejects.toThrow('SIMULATED_MEMBER_FAILURE');

    const count = await prisma.workspace.count({ where: { name: 'Should Rollback' } });
    expect(count).toBe(0);
  });

  it('30-33, 35-40. enforces project permissions, default Development env, slug uniqueness, archive & cross-workspace isolation', async () => {
    // 30. ADMIN creates project
    const p1Res = await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ name: 'AI Support Desk', slug: 'ai-support-desk', description: 'Main app' })
      .expect(201);
    const projectAId = p1Res.body.data.project.id as string;
    expect(p1Res.body.data.project.environmentCount).toBe(1);

    // 33. Default Development environment created
    const envsRes = await request(app)
      .get(`/api/v1/workspaces/${wsAId}/projects/${projectAId}/environments`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(200);
    expect(envsRes.body.data).toHaveLength(1);
    expect(envsRes.body.data[0].slug).toBe('development');
    expect(envsRes.body.data[0].type).toBe('DEVELOPMENT');

    // 35. Explicit slug conflict in same workspace -> 409; same slug allowed in Workspace B!
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ name: 'Duplicate Slug', slug: 'ai-support-desk' })
      .expect(409);

    const pBRes = await request(app)
      .post(`/api/v1/workspaces/${wsBId}/projects`)
      .set('Authorization', `Bearer ${userD.token}`)
      .send({ name: 'AI Support Desk', slug: 'ai-support-desk' })
      .expect(201);
    const projectBId = pBRes.body.data.project.id as string;

    // 31. DEVELOPER creates & updates project, cannot archive (37)
    const pDev = await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ name: 'Billing Service' })
      .expect(201);
    const devProjectId = pDev.body.data.project.id as string;
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}/projects/${devProjectId}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ description: 'Updated by dev' })
      .expect(200);
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects/${devProjectId}/archive`)
      .set('Authorization', `Bearer ${userB.token}`)
      .expect(403);

    // 32. VIEWER cannot create project
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects`)
      .set('Authorization', `Bearer ${userC.token}`)
      .send({ name: 'Forbidden Project' })
      .expect(403);

    // 38-39. Cross-workspace project read & update denied (404)
    await request(app)
      .get(`/api/v1/workspaces/${wsAId}/projects/${projectBId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(404);
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}/projects/${projectBId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ name: 'Hijack' })
      .expect(404);

    // 36, 40. ADMIN archives project -> unavailable from active listing & detail & child env routes
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects/${devProjectId}/archive`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(200);
    await request(app)
      .get(`/api/v1/workspaces/${wsAId}/projects/${devProjectId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(404);
    await request(app)
      .get(`/api/v1/workspaces/${wsAId}/projects/${devProjectId}/environments`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(404);
  });

  it('34. rolls back project creation if default environment creation fails', async () => {
    const failingProjectRepo = {
      ...createProjectRepository(),
      async createDefaultEnvironment() {
        throw new Error('SIMULATED_ENV_FAILURE');
      },
    };
    const svc = createProjectService({
      prisma,
      projectRepository: failingProjectRepo,
      authorizationService: createAuthorizationService(prisma),
      auditService: createAuditService(createAuditRepository()),
    });

    await expect(
      svc.createProject({
        actorUserId: userA.id,
        workspaceId: wsAId,
        name: 'Atomic Fail Project',
        requestId: 'proj-rollback-test',
      }),
    ).rejects.toThrow('SIMULATED_ENV_FAILURE');

    const count = await prisma.project.count({ where: { name: 'Atomic Fail Project' } });
    expect(count).toBe(0);
  });

  it('41-46. enforces environment CRUD, slug uniqueness, VIEWER read-only, parent validation, and last-environment deletion restriction', async () => {
    const projA = await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ name: 'Core API' })
      .expect(201);
    const projectAId = projA.body.data.project.id as string;

    const projA2 = await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ name: 'Worker API' })
      .expect(201);
    const projectA2Id = projA2.body.data.project.id as string;

    const projB = await request(app)
      .post(`/api/v1/workspaces/${wsBId}/projects`)
      .set('Authorization', `Bearer ${userD.token}`)
      .send({ name: 'Beta API' })
      .expect(201);
    const projectBId = projB.body.data.project.id as string;

    // 41. Create STAGING environment as DEVELOPER
    const stagingRes = await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects/${projectAId}/environments`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ name: 'Staging', type: 'STAGING' })
      .expect(201);
    const stagingId = stagingRes.body.data.environment.id as string;

    // 42. Duplicate slug in same project -> 409
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects/${projectAId}/environments`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ name: 'Staging', type: 'STAGING' })
      .expect(409);

    // 43. VIEWER cannot create/update/delete environments
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/projects/${projectAId}/environments`)
      .set('Authorization', `Bearer ${userC.token}`)
      .send({ name: 'Prod', type: 'PRODUCTION' })
      .expect(403);
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}/projects/${projectAId}/environments/${stagingId}`)
      .set('Authorization', `Bearer ${userC.token}`)
      .send({ name: 'Nope' })
      .expect(403);
    await request(app)
      .delete(`/api/v1/workspaces/${wsAId}/projects/${projectAId}/environments/${stagingId}`)
      .set('Authorization', `Bearer ${userC.token}`)
      .expect(403);

    // 44. Wrong parent project rejected (404)
    await request(app)
      .get(`/api/v1/workspaces/${wsAId}/projects/${projectA2Id}/environments/${stagingId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(404);

    // 45. Wrong parent workspace rejected (404)
    await request(app)
      .get(`/api/v1/workspaces/${wsBId}/projects/${projectAId}/environments/${stagingId}`)
      .set('Authorization', `Bearer ${userD.token}`)
      .expect(404);
    await request(app)
      .get(`/api/v1/workspaces/${wsAId}/projects/${projectBId}/environments`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(404);

    // 46. Delete Staging succeeds (2 -> 1); deleting the LAST remaining environment is blocked (409)
    await request(app)
      .delete(`/api/v1/workspaces/${wsAId}/projects/${projectAId}/environments/${stagingId}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .expect(200);

    const remainingList = await request(app)
      .get(`/api/v1/workspaces/${wsAId}/projects/${projectAId}/environments`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(200);
    expect(remainingList.body.data).toHaveLength(1);
    const lastEnvId = remainingList.body.data[0].id as string;

    const delLast = await request(app)
      .delete(`/api/v1/workspaces/${wsAId}/projects/${projectAId}/environments/${lastEnvId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(409);
    expect(delLast.body.error.code).toBe('LAST_ENVIRONMENT_PROTECTED');
  });

  it('55, 59. handles database failure (503) and Redis rate limiting (429)', async () => {
    // 55. Database unavailable returns 503
    const downPrisma = new Proxy(prisma, {
      get(target, prop, receiver) {
        if (prop === 'workspaceMember') {
          return {
            findFirst: async () => {
              const err = new Error("Can't reach database server");
              Object.assign(err, { code: 'P1001' });
              throw err;
            },
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const downApp = buildWorkspaceTestApp({ prisma: downPrisma }).app;
    await request(downApp)
      .get(`/api/v1/workspaces/${wsAId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(503);

    // 59. Rate limiting returns 429 with Retry-After header
    const redis = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6380', {
      maxRetriesPerRequest: 2,
    });
    const prefix = `tracepilot:test:wsrl:${Date.now()}`;
    try {
      const limiter = createIpRateLimiter(createRedisCounterStore(redis), 'workspace', {
        max: 2,
        windowSec: 60,
        prefix,
      });
      const limitedApp = buildWorkspaceTestApp({ prisma, rateLimiter: limiter }).app;
      await request(limitedApp)
        .get('/api/v1/workspaces')
        .set('Authorization', `Bearer ${userA.token}`)
        .expect(200);
      await request(limitedApp)
        .get('/api/v1/workspaces')
        .set('Authorization', `Bearer ${userA.token}`)
        .expect(200);
      const r429 = await request(limitedApp)
        .get('/api/v1/workspaces')
        .set('Authorization', `Bearer ${userA.token}`)
        .expect(429);
      expect(r429.headers['retry-after']).toBeDefined();
    } finally {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
        cursor = next;
        if (keys.length > 0) await redis.del(...keys);
      } while (cursor !== '0');
      await redis.quit();
    }
  });
});
