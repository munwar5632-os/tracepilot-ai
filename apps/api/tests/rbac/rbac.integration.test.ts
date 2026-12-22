import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  buildWorkspaceTestApp,
  createTestDb,
  seedVerifiedUserWithSession,
  seedWorkspaceWithMember,
  type FixtureUser,
} from '../helpers/workspace-test-app.js';

describe('Phase 2E RBAC, Members, Last-Admin Concurrency & Audit Logs (Real PG)', () => {
  const { pool, prisma } = createTestDb();
  const { app, jwtService } = buildWorkspaceTestApp({ prisma });

  let userA: FixtureUser; // ADMIN in Workspace A
  let userB: FixtureUser; // DEVELOPER in Workspace A
  let userC: FixtureUser; // VIEWER in Workspace A
  let userD: FixtureUser; // ADMIN in Workspace B
  let userE: FixtureUser; // Unverified user
  let userF: FixtureUser; // Second ADMIN in Workspace A
  let wsAId: string;
  let wsBId: string;
  let memberAId: string;
  let memberBId: string;
  let memberCId: string;
  let memberDId: string;
  let memberFId: string;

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

    userA = await seedVerifiedUserWithSession(prisma, jwtService, { label: 'user-a-admin' });
    userB = await seedVerifiedUserWithSession(prisma, jwtService, { label: 'user-b-dev' });
    userC = await seedVerifiedUserWithSession(prisma, jwtService, { label: 'user-c-viewer' });
    userD = await seedVerifiedUserWithSession(prisma, jwtService, { label: 'user-d-wsb' });
    userE = await seedVerifiedUserWithSession(prisma, jwtService, {
      label: 'user-e-unverified',
      verified: false,
    });
    userF = await seedVerifiedUserWithSession(prisma, jwtService, { label: 'user-f-admin2' });

    const wsA = await seedWorkspaceWithMember(prisma, userA.id, 'Workspace Alpha');
    const wsB = await seedWorkspaceWithMember(prisma, userD.id, 'Workspace Beta');
    wsAId = wsA.workspace.id;
    wsBId = wsB.workspace.id;
    memberAId = wsA.membership.id;
    memberDId = wsB.membership.id;

    memberBId = (
      await prisma.workspaceMember.create({
        data: { workspaceId: wsAId, userId: userB.id, role: 'DEVELOPER' },
      })
    ).id;
    memberCId = (
      await prisma.workspaceMember.create({
        data: { workspaceId: wsAId, userId: userC.id, role: 'VIEWER' },
      })
    ).id;
    memberFId = (
      await prisma.workspaceMember.create({
        data: { workspaceId: wsAId, userId: userF.id, role: 'ADMIN' },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await pool.end();
  });

  it('1-5, 7-8. enforces auth, revoked session, verified email, live DB role lookup, and immediate role change', async () => {
    // 1. Unauthenticated
    await request(app).get('/api/v1/workspaces').expect(401);
    // 2. Invalid JWT
    await request(app)
      .get('/api/v1/workspaces')
      .set('Authorization', 'Bearer invalid.jwt.tokenvaluehere')
      .expect(401);
    // 3. Revoked session
    const revokedUser = await seedVerifiedUserWithSession(prisma, jwtService, {
      label: 'revoked',
    });
    await prisma.session.update({
      where: { id: revokedUser.sessionId },
      data: { revokedAt: new Date(), revocationReason: 'test_revoke' },
    });
    await request(app)
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${revokedUser.token}`)
      .expect(401);
    // 4. Unverified account denied workspace access (403)
    const unverifiedRes = await request(app)
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${userE.token}`)
      .expect(403);
    expect(unverifiedRes.body.error.code).toBe('FORBIDDEN');
    // 5. Verified account allowed
    await request(app)
      .get(`/api/v1/workspaces/${wsAId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(200);

    // 7-8. DEVELOPER cannot update workspace initially, then immediately CAN once promoted in DB (same JWT!)
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ name: 'Should Fail' })
      .expect(403);

    await prisma.workspaceMember.update({
      where: { id: memberBId },
      data: { role: 'ADMIN' },
    });

    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ name: 'Promoted Admin Rename' })
      .expect(200);
  });

  it('13-15, 57. enforces workspace role permissions and different roles across workspaces', async () => {
    // ADMIN updates workspace A
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ name: 'Alpha Updated' })
      .expect(200);
    // DEVELOPER and VIEWER cannot update workspace A
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ name: 'Dev Rename' })
      .expect(403);
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}`)
      .set('Authorization', `Bearer ${userC.token}`)
      .send({ name: 'Viewer Rename' })
      .expect(403);
    // VIEWER cannot archive workspace A
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/archive`)
      .set('Authorization', `Bearer ${userC.token}`)
      .expect(403);

    // 57. Add User C (VIEWER in A) as ADMIN in Workspace B -> allowed in B, still read-only in A
    await request(app)
      .post(`/api/v1/workspaces/${wsBId}/members`)
      .set('Authorization', `Bearer ${userD.token}`)
      .send({ email: userC.email, role: 'ADMIN' })
      .expect(201);

    await request(app)
      .patch(`/api/v1/workspaces/${wsBId}`)
      .set('Authorization', `Bearer ${userC.token}`)
      .send({ name: 'Beta By Dual-Role User' })
      .expect(200);
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}`)
      .set('Authorization', `Bearer ${userC.token}`)
      .send({ name: 'Alpha Denied' })
      .expect(403);
  });

  it('18-24, 29. handles member addition, validation, duplicate rejection, role updates, removal, and cross-workspace denial', async () => {
    const newUser = await seedVerifiedUserWithSession(prisma, jwtService, { label: 'new-dev' });

    // 18. ADMIN adds eligible verified user
    const addRes = await request(app)
      .post(`/api/v1/workspaces/${wsAId}/members`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ email: newUser.email, role: 'DEVELOPER' })
      .expect(201);
    const addedMemberId = addRes.body.data.member.id as string;
    expect(addRes.body.data.member.role).toBe('DEVELOPER');
    expect(addRes.body.data.member).not.toHaveProperty('passwordHash');

    // Cannot add unverified user
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/members`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ email: userE.email, role: 'VIEWER' })
      .expect(400);

    // 19. Duplicate membership rejected (409)
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/members`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ email: newUser.email, role: 'VIEWER' })
      .expect(409);

    // 20. Invalid role rejected (400)
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/members`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ email: userD.email, role: 'SUPERADMIN' })
      .expect(400);

    // 21-22. DEVELOPER cannot add members; VIEWER cannot change roles or self-promote
    await request(app)
      .post(`/api/v1/workspaces/${wsAId}/members`)
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ email: userD.email, role: 'VIEWER' })
      .expect(403);
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}/members/${memberCId}`)
      .set('Authorization', `Bearer ${userC.token}`)
      .send({ role: 'ADMIN' })
      .expect(403);

    // 23. ADMIN changes role
    const patchRes = await request(app)
      .patch(`/api/v1/workspaces/${wsAId}/members/${addedMemberId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ role: 'VIEWER' })
      .expect(200);
    expect(patchRes.body.data.member.role).toBe('VIEWER');

    // 29. Cross-workspace member modification denied (memberD belongs to Workspace B, not A)
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}/members/${memberDId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ role: 'VIEWER' })
      .expect(404);
    await request(app)
      .delete(`/api/v1/workspaces/${wsBId}/members/${memberBId}`)
      .set('Authorization', `Bearer ${userD.token}`)
      .expect(404);

    // 24. Member removal immediately prevents workspace access (404)
    await request(app)
      .delete(`/api/v1/workspaces/${wsAId}/members/${addedMemberId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(200);
    await request(app)
      .get(`/api/v1/workspaces/${wsAId}`)
      .set('Authorization', `Bearer ${newUser.token}`)
      .expect(404);
  });

  it('25-28. protects last-admin invariant under sequential and concurrent removals/demotions', async () => {
    // Workspace B has only 1 ADMIN (userD) -> sequential removal & demotion rejected (409)
    const delLast = await request(app)
      .delete(`/api/v1/workspaces/${wsBId}/members/${memberDId}`)
      .set('Authorization', `Bearer ${userD.token}`)
      .expect(409);
    expect(delLast.body.error.code).toBe('LAST_ADMIN_PROTECTED');

    const demoteLast = await request(app)
      .patch(`/api/v1/workspaces/${wsBId}/members/${memberDId}`)
      .set('Authorization', `Bearer ${userD.token}`)
      .send({ role: 'DEVELOPER' })
      .expect(409);
    expect(demoteLast.body.error.code).toBe('LAST_ADMIN_PROTECTED');

    // 27. Workspace A has 2 ADMINs (userA, userF). Concurrent removal of EACH OTHER -> exactly one 200 and one 409/404!
    const [rem1, rem2] = await Promise.all([
      request(app)
        .delete(`/api/v1/workspaces/${wsAId}/members/${memberFId}`)
        .set('Authorization', `Bearer ${userA.token}`),
      request(app)
        .delete(`/api/v1/workspaces/${wsAId}/members/${memberAId}`)
        .set('Authorization', `Bearer ${userF.token}`),
    ]);
    const removalStatuses = [rem1.status, rem2.status].sort();
    expect(removalStatuses[0]).toBe(200);
    expect([404, 409]).toContain(removalStatuses[1]);
    const remainingAdminsAfterRemove = await prisma.workspaceMember.count({
      where: { workspaceId: wsAId, role: 'ADMIN' },
    });
    expect(remainingAdminsAfterRemove).toBe(1);

    // 28. Re-add a second ADMIN, then fire concurrent demotions -> exactly one 200 and one 403/409!
    const survivingAdmin = await prisma.workspaceMember.findFirst({
      where: { workspaceId: wsAId, role: 'ADMIN' },
    });
    const survivingUser = survivingAdmin!.userId === userA.id ? userA : userF;
    const otherUser = survivingAdmin!.userId === userA.id ? userF : userA;

    const readded = await request(app)
      .post(`/api/v1/workspaces/${wsAId}/members`)
      .set('Authorization', `Bearer ${survivingUser.token}`)
      .send({ email: otherUser.email, role: 'ADMIN' })
      .expect(201);
    const readdedMemberId = readded.body.data.member.id as string;

    const [dem1, dem2] = await Promise.all([
      request(app)
        .patch(`/api/v1/workspaces/${wsAId}/members/${readdedMemberId}`)
        .set('Authorization', `Bearer ${survivingUser.token}`)
        .send({ role: 'DEVELOPER' }),
      request(app)
        .patch(`/api/v1/workspaces/${wsAId}/members/${survivingAdmin!.id}`)
        .set('Authorization', `Bearer ${otherUser.token}`)
        .send({ role: 'DEVELOPER' }),
    ]);
    const demoteStatuses = [dem1.status, dem2.status].sort();
    expect(demoteStatuses[0]).toBe(200);
    expect([403, 409]).toContain(demoteStatuses[1]);

    const remainingAdminsAfterDemote = await prisma.workspaceMember.count({
      where: { workspaceId: wsAId, role: 'ADMIN' },
    });
    expect(remainingAdminsAfterDemote).toBe(1);
  });

  it('47-52, 54, 58. restricts audit logs to ADMIN, isolates workspaces, strips secrets, paginates stably, validates UUIDs & correlationId', async () => {
    const corrId = `corr-${crypto.randomUUID()}`;
    await request(app)
      .patch(`/api/v1/workspaces/${wsAId}`)
      .set('Authorization', `Bearer ${userA.token}`)
      .set('X-Request-Id', corrId)
      .send({ name: 'Alpha Corr' })
      .expect(200);

    await request(app)
      .patch(`/api/v1/workspaces/${wsBId}`)
      .set('Authorization', `Bearer ${userD.token}`)
      .send({ name: 'Beta Secret Rename' })
      .expect(200);

    // Global auth event (workspaceId = null) must NOT appear in workspace audit logs
    await prisma.auditLog.create({
      data: {
        workspaceId: null,
        actorUserId: userA.id,
        action: 'AUTH_LOGIN_SUCCEEDED',
        resourceType: 'session',
        metadata: { password: 'should-never-appear' },
      },
    });
    // Workspace A event with forbidden key injected directly in DB must be stripped on read
    await prisma.auditLog.create({
      data: {
        workspaceId: wsAId,
        actorUserId: userA.id,
        action: 'PROJECT_UPDATED',
        resourceType: 'project',
        metadata: { field: 'name', token: 'secret-token', passwordHash: 'hash' },
      },
    });

    // 48-49. DEVELOPER & VIEWER denied
    await request(app)
      .get(`/api/v1/workspaces/${wsAId}/audit-logs`)
      .set('Authorization', `Bearer ${userB.token}`)
      .expect(403);
    await request(app)
      .get(`/api/v1/workspaces/${wsAId}/audit-logs`)
      .set('Authorization', `Bearer ${userC.token}`)
      .expect(403);

    // 50-52. ADMIN reads Workspace A audit logs with cursor pagination (limit=1)
    const page1 = await request(app)
      .get(`/api/v1/workspaces/${wsAId}/audit-logs?limit=1`)
      .set('Authorization', `Bearer ${userA.token}`)
      .set('X-Request-Id', 'page-1-req')
      .expect(200);
    expect(page1.body.requestId).toBe('page-1-req');
    expect(page1.body.data).toHaveLength(1);
    expect(page1.body.pagination.hasMore).toBe(true);
    expect(page1.body.pagination.nextCursor).toBeTruthy();

    const allPage = await request(app)
      .get(`/api/v1/workspaces/${wsAId}/audit-logs?limit=50`)
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(200);
    const items = allPage.body.data as Array<{
      workspaceId: string;
      action: string;
      correlationId: string | null;
      metadata: Record<string, unknown> | null;
    }>;
    expect(items.every((i) => i.workspaceId === wsAId)).toBe(true);
    expect(items.some((i) => i.action === 'AUTH_LOGIN_SUCCEEDED')).toBe(false);
    expect(items.some((i) => i.correlationId === corrId)).toBe(true);
    const strippedEvent = items.find((i) => i.action === 'PROJECT_UPDATED');
    expect(strippedEvent?.metadata).toEqual({ field: 'name' });

    // No duplicates across cursor pages
    const page2 = await request(app)
      .get(
        `/api/v1/workspaces/${wsAId}/audit-logs?limit=1&cursor=${encodeURIComponent(page1.body.pagination.nextCursor)}`,
      )
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(200);
    expect(page2.body.data[0].id).not.toBe(page1.body.data[0].id);

    // 54. Invalid UUID rejected (400)
    await request(app)
      .get('/api/v1/workspaces/not-a-uuid')
      .set('Authorization', `Bearer ${userA.token}`)
      .expect(400);
  });
});
