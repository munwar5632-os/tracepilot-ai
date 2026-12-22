import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runSeed } from '../../prisma/seed.js';
import { createPrismaClient, type PrismaClient } from '../../src/lib/prisma.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootEnvPath = path.resolve(__dirname, '../../../../.env');

dotenv.config({ path: rootEnvPath });

function resolveTestDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  if (explicit) {
    return explicit;
  }
  const devUrl = process.env.DATABASE_URL;
  if (!devUrl) {
    throw new Error('Either TEST_DATABASE_URL or DATABASE_URL must be configured');
  }
  const url = new URL(devUrl);
  url.pathname = '/tracepilot_test';
  return url.toString();
}

function assertSafeTestDatabase(databaseUrl: string): { host: string; port: string; db: string } {
  const url = new URL(databaseUrl);
  const host = url.hostname;
  const port = url.port || '5432';
  const db = url.pathname.replace(/^\//, '');

  if (!['127.0.0.1', 'localhost'].includes(host)) {
    throw new Error(`Unsafe test DB host "${host}". Refusing to run destructive test helpers.`);
  }
  if (!db.startsWith('tracepilot_') || !db.endsWith('_test')) {
    throw new Error(
      `Unsafe test DB name "${db}". Test DB must start with "tracepilot_" and end with "_test".`,
    );
  }
  if (port === '5432' || port === '5433') {
    throw new Error(`Refusing to touch reserved port ${port} (belongs to another local project).`);
  }
  return { host, port, db };
}

function randomHash(): string {
  return crypto.randomBytes(32).toString('hex');
}

function fakePasswordHash(): string {
  return `!test-non-login:${crypto.randomBytes(16).toString('hex')}`;
}

function futureDate(minutesFromNow = 60): Date {
  return new Date(Date.now() + minutesFromNow * 60_000);
}

describe('PostgreSQL + Prisma Phase 2A Integration Tests', () => {
  const testDatabaseUrl = resolveTestDatabaseUrl();
  let pool: pg.Pool;
  let prisma: PrismaClient;

  beforeAll(async () => {
    assertSafeTestDatabase(testDatabaseUrl);
    pool = new pg.Pool({ connectionString: testDatabaseUrl, max: 5 });
    prisma = createPrismaClient(pool, 'test');

    // Confirm pgvector is enabled in the isolated test database
    const ext = await pool.query<{ extversion: string }>(
      "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
    );
    expect(ext.rows[0]?.extversion).toBeDefined();
  });

  beforeEach(async () => {
    // Truncate ONLY tables inside the verified tracepilot_*_test database.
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
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await pool.end();
  });

  async function createSampleUser(email = 'alice@tracepilot.test', fullName = 'Alice Test') {
    return prisma.user.create({
      data: {
        fullName,
        email,
        emailNormalized: email.trim().toLowerCase(),
        passwordHash: fakePasswordHash(),
      },
    });
  }

  it('1. creates a user with UUID, normalized email, UTC timestamps, and ACTIVE default', async () => {
    const user = await createSampleUser('Alice@TracePilot.Test', 'Alice Example');
    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(user.emailNormalized).toBe('alice@tracepilot.test');
    expect(user.status).toBe('ACTIVE');
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.createdAt).toBeInstanceOf(Date);
  });

  it('2. rejects duplicate email', async () => {
    await createSampleUser('dup@tracepilot.test');
    await expect(createSampleUser('dup@tracepilot.test')).rejects.toThrow();
  });

  it('3. enforces case-insensitive email uniqueness (including direct raw SQL)', async () => {
    await createSampleUser('CaseUser@TracePilot.Test');
    await expect(createSampleUser('caseuser@tracepilot.test')).rejects.toThrow();

    // Even direct raw SQL with mismatched casing must be rejected by users_email_lower_key / CHECK
    await expect(
      pool.query(
        `INSERT INTO users (full_name, email, email_normalized, password_hash, updated_at)
         VALUES ($1, $2, $3, $4, now())`,
        ['Bad Case', 'CASEUSER@tracepilot.test', 'caseuser@tracepilot.test', fakePasswordHash()],
      ),
    ).rejects.toThrow();
  });

  it('4. creates a workspace linked to creator', async () => {
    const user = await createSampleUser();
    const ws = await prisma.workspace.create({
      data: { name: 'Acme Ops', slug: 'acme-ops', createdById: user.id },
    });
    expect(ws.slug).toBe('acme-ops');
    expect(ws.createdById).toBe(user.id);
    expect(ws.isDemo).toBe(false);
  });

  it('5. creates workspace memberships across multiple workspaces with different roles', async () => {
    const user = await createSampleUser();
    const ws1 = await prisma.workspace.create({ data: { name: 'WS 1', slug: 'ws-one' } });
    const ws2 = await prisma.workspace.create({ data: { name: 'WS 2', slug: 'ws-two' } });

    const m1 = await prisma.workspaceMember.create({
      data: { workspaceId: ws1.id, userId: user.id, role: 'ADMIN' },
    });
    const m2 = await prisma.workspaceMember.create({
      data: { workspaceId: ws2.id, userId: user.id, role: 'VIEWER' },
    });
    expect(m1.role).toBe('ADMIN');
    expect(m2.role).toBe('VIEWER');
  });

  it('6. rejects duplicate workspace membership', async () => {
    const user = await createSampleUser();
    const ws = await prisma.workspace.create({ data: { name: 'WS', slug: 'ws-dup' } });
    await prisma.workspaceMember.create({
      data: { workspaceId: ws.id, userId: user.id, role: 'DEVELOPER' },
    });
    await expect(
      prisma.workspaceMember.create({
        data: { workspaceId: ws.id, userId: user.id, role: 'ADMIN' },
      }),
    ).rejects.toThrow();
  });

  it('7. allows the same project slug across different workspaces', async () => {
    const ws1 = await prisma.workspace.create({ data: { name: 'WS A', slug: 'ws-a' } });
    const ws2 = await prisma.workspace.create({ data: { name: 'WS B', slug: 'ws-b' } });

    const p1 = await prisma.project.create({
      data: { workspaceId: ws1.id, name: 'Core API', slug: 'core-api' },
    });
    const p2 = await prisma.project.create({
      data: { workspaceId: ws2.id, name: 'Core API', slug: 'core-api' },
    });
    expect(p1.id).not.toBe(p2.id);
  });

  it('8. rejects duplicate project slug within the same workspace', async () => {
    const ws = await prisma.workspace.create({ data: { name: 'WS A', slug: 'ws-a' } });
    await prisma.project.create({
      data: { workspaceId: ws.id, name: 'Core API', slug: 'core-api' },
    });
    await expect(
      prisma.project.create({
        data: { workspaceId: ws.id, name: 'Core API 2', slug: 'core-api' },
      }),
    ).rejects.toThrow();
  });

  it('9. enforces environment relationships, uniqueness, and cross-workspace composite FK', async () => {
    const ws1 = await prisma.workspace.create({ data: { name: 'WS 1', slug: 'ws-env-1' } });
    const ws2 = await prisma.workspace.create({ data: { name: 'WS 2', slug: 'ws-env-2' } });
    const proj = await prisma.project.create({
      data: { workspaceId: ws1.id, name: 'Orders', slug: 'orders' },
    });

    const env = await prisma.environment.create({
      data: {
        workspaceId: ws1.id,
        projectId: proj.id,
        name: 'Production',
        slug: 'production',
        type: 'PRODUCTION',
      },
    });
    expect(env.type).toBe('PRODUCTION');

    // Duplicate slug within same project rejected
    await expect(
      prisma.environment.create({
        data: {
          workspaceId: ws1.id,
          projectId: proj.id,
          name: 'Prod Duplicate',
          slug: 'production',
          type: 'PRODUCTION',
        },
      }),
    ).rejects.toThrow();

    // Cross-workspace attachment MUST be rejected by composite FK (project_id, workspace_id)
    await expect(
      prisma.environment.create({
        data: {
          workspaceId: ws2.id,
          projectId: proj.id,
          name: 'Cross Tenant',
          slug: 'staging',
          type: 'STAGING',
        },
      }),
    ).rejects.toThrow();
  });

  it('10. rejects invalid foreign keys', async () => {
    const fakeUuid = crypto.randomUUID();
    await expect(
      prisma.project.create({
        data: { workspaceId: fakeUuid, name: 'Ghost', slug: 'ghost' },
      }),
    ).rejects.toThrow();
  });

  it('11. manages session relationships and expires_at > created_at check', async () => {
    const user = await createSampleUser();
    const session = await prisma.session.create({
      data: {
        userId: user.id,
        deviceName: 'Windows Chrome',
        ipAddress: '127.0.0.1',
        expiresAt: futureDate(60),
      },
    });
    expect(session.userId).toBe(user.id);
    expect(session.revokedAt).toBeNull();

    // Past expiry rejected by CHECK constraint
    await expect(
      prisma.session.create({
        data: {
          userId: user.id,
          expiresAt: new Date(Date.now() - 60_000),
        },
      }),
    ).rejects.toThrow();
  });

  it('12. enforces refresh token hash uniqueness, rotation chain, and non-self-replacement', async () => {
    const user = await createSampleUser();
    const session = await prisma.session.create({
      data: { userId: user.id, expiresAt: futureDate(60) },
    });
    const familyId = crypto.randomUUID();
    const hash1 = randomHash();
    const hash2 = randomHash();

    const t1 = await prisma.refreshToken.create({
      data: { sessionId: session.id, tokenHash: hash1, familyId, expiresAt: futureDate(120) },
    });

    // Duplicate token hash rejected
    await expect(
      prisma.refreshToken.create({
        data: { sessionId: session.id, tokenHash: hash1, familyId, expiresAt: futureDate(120) },
      }),
    ).rejects.toThrow();

    // Self-replacement rejected by CHECK constraint
    await expect(
      prisma.refreshToken.update({
        where: { id: t1.id },
        data: { replacedByTokenId: t1.id },
      }),
    ).rejects.toThrow();

    // Valid rotation link
    const t2 = await prisma.refreshToken.create({
      data: { sessionId: session.id, tokenHash: hash2, familyId, expiresAt: futureDate(120) },
    });
    const rotated = await prisma.refreshToken.update({
      where: { id: t1.id },
      data: { usedAt: new Date(), replacedByTokenId: t2.id },
    });
    expect(rotated.replacedByTokenId).toBe(t2.id);
  });

  it('13. manages email verification token relationships and hash uniqueness', async () => {
    const user = await createSampleUser();
    const tokenHash = randomHash();
    const token = await prisma.emailVerificationToken.create({
      data: { userId: user.id, tokenHash, expiresAt: futureDate(30) },
    });
    expect(token.consumedAt).toBeNull();

    await expect(
      prisma.emailVerificationToken.create({
        data: { userId: user.id, tokenHash, expiresAt: futureDate(30) },
      }),
    ).rejects.toThrow();
  });

  it('14. manages password reset token relationships and hash uniqueness', async () => {
    const user = await createSampleUser();
    const tokenHash = randomHash();
    const token = await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash, expiresAt: futureDate(15) },
    });
    expect(token.consumedAt).toBeNull();

    await expect(
      prisma.passwordResetToken.create({
        data: { userId: user.id, tokenHash, expiresAt: futureDate(15) },
      }),
    ).rejects.toThrow();
  });

  it('15. preserves audit log history when workspace and actor user are deleted (SET NULL)', async () => {
    const user = await createSampleUser();
    const ws = await prisma.workspace.create({ data: { name: 'Audit WS', slug: 'audit-ws' } });

    const audit = await prisma.auditLog.create({
      data: {
        workspaceId: ws.id,
        actorUserId: user.id,
        action: 'workspace.created',
        resourceType: 'workspace',
        resourceId: ws.id,
        correlationId: 'corr-audit-1',
        metadata: { source: 'integration-test', redacted: true },
      },
    });

    await prisma.workspace.delete({ where: { id: ws.id } });
    await prisma.user.delete({ where: { id: user.id } });

    const preserved = await prisma.auditLog.findUnique({ where: { id: audit.id } });
    expect(preserved).not.toBeNull();
    expect(preserved?.workspaceId).toBeNull();
    expect(preserved?.actorUserId).toBeNull();
    expect(preserved?.action).toBe('workspace.created');
    expect(preserved?.resourceId).toBe(ws.id);
  });

  it('16. rolls back user, workspace, and membership atomically on constraint violation', async () => {
    const existing = await prisma.workspace.create({
      data: { name: 'Taken', slug: 'taken-slug' },
    });
    expect(existing.slug).toBe('taken-slug');

    await expect(
      prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            fullName: 'Rollback User',
            email: 'rollback@tracepilot.test',
            emailNormalized: 'rollback@tracepilot.test',
            passwordHash: fakePasswordHash(),
          },
        });
        const ws = await tx.workspace.create({
          data: { name: 'Temp WS', slug: 'temp-ws', createdById: user.id },
        });
        await tx.workspaceMember.create({
          data: { workspaceId: ws.id, userId: user.id, role: 'ADMIN' },
        });
        // Deliberately trigger unique slug conflict inside the same transaction
        await tx.workspace.create({
          data: { name: 'Duplicate', slug: 'taken-slug', createdById: user.id },
        });
      }),
    ).rejects.toThrow();

    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.workspace.count()).toBe(1);
    expect(await prisma.workspaceMember.count()).toBe(0);
  });

  it('17. allows exactly one user when concurrent duplicate creations race', async () => {
    const attempts = await Promise.allSettled([
      createSampleUser('race@tracepilot.test', 'Race 1'),
      createSampleUser('RACE@tracepilot.test', 'Race 2'),
    ]);

    const fulfilled = attempts.filter((r) => r.status === 'fulfilled');
    const rejected = attempts.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(await prisma.user.count()).toBe(1);
  });

  it('18. runs development seed idempotently without duplicating records', async () => {
    await runSeed(testDatabaseUrl);
    const firstCounts = {
      users: await prisma.user.count(),
      workspaces: await prisma.workspace.count(),
      members: await prisma.workspaceMember.count(),
      projects: await prisma.project.count(),
      environments: await prisma.environment.count(),
      auditLogs: await prisma.auditLog.count(),
    };

    await runSeed(testDatabaseUrl);
    const secondCounts = {
      users: await prisma.user.count(),
      workspaces: await prisma.workspace.count(),
      members: await prisma.workspaceMember.count(),
      projects: await prisma.project.count(),
      environments: await prisma.environment.count(),
      auditLogs: await prisma.auditLog.count(),
    };

    expect(firstCounts).toEqual({
      users: 3,
      workspaces: 1,
      members: 3,
      projects: 1,
      environments: 3,
      auditLogs: 1,
    });
    expect(secondCounts).toEqual(firstCounts);

    const demoWs = await prisma.workspace.findUnique({ where: { slug: 'tracepilot-demo' } });
    expect(demoWs?.isDemo).toBe(true);
    const demoProj = await prisma.project.findFirst({ where: { slug: 'demo-commerce' } });
    expect(demoProj?.isDemo).toBe(true);
  });
});
