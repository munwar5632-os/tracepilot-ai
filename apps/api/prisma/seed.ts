import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import { createPrismaClient } from '../src/lib/prisma.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootEnvPath = path.resolve(__dirname, '../../../.env');

dotenv.config({ path: rootEnvPath });

const DEMO_WORKSPACE_SLUG = 'tracepilot-demo';
const DEMO_PROJECT_SLUG = 'demo-commerce';
const SEED_AUDIT_CORRELATION_ID = 'seed-demo-init-v1';

/**
 * Generates a non-login-capable credential marker so seeded demo identities
 * never store plaintext passwords or known default secrets.
 */
function nonLoginPasswordPlaceholder(): string {
  return `!disabled-demo-account:${crypto.randomBytes(24).toString('hex')}`;
}

export async function runSeed(databaseUrl: string): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run development seed when NODE_ENV=production');
  }

  const parsed = new URL(databaseUrl);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!dbName.startsWith('tracepilot_')) {
    throw new Error(`Refusing to seed unexpected database "${dbName}"`);
  }

  const pool = new pg.Pool({ connectionString: databaseUrl, max: 3 });
  const prisma = createPrismaClient(pool, process.env.NODE_ENV ?? 'development');

  try {
    await prisma.$transaction(async (tx) => {
      const demoUsers = [
        {
          fullName: 'Demo Admin (Sample)',
          email: 'demo-admin@tracepilot.example.invalid',
          role: 'ADMIN' as const,
        },
        {
          fullName: 'Demo Developer (Sample)',
          email: 'demo-dev@tracepilot.example.invalid',
          role: 'DEVELOPER' as const,
        },
        {
          fullName: 'Demo Viewer (Sample)',
          email: 'demo-viewer@tracepilot.example.invalid',
          role: 'VIEWER' as const,
        },
      ];

      const userRecords = [];
      for (const spec of demoUsers) {
        const emailNormalized = spec.email.trim().toLowerCase();
        const user = await tx.user.upsert({
          where: { emailNormalized },
          update: {
            fullName: spec.fullName,
          },
          create: {
            fullName: spec.fullName,
            email: spec.email,
            emailNormalized,
            passwordHash: nonLoginPasswordPlaceholder(),
            status: 'ACTIVE',
          },
        });
        userRecords.push({ user, role: spec.role });
      }

      const adminUser = userRecords[0]?.user;
      if (!adminUser) {
        throw new Error('Failed to upsert demo admin user');
      }

      const workspace = await tx.workspace.upsert({
        where: { slug: DEMO_WORKSPACE_SLUG },
        update: {
          name: 'TracePilot Demo',
          isDemo: true,
        },
        create: {
          name: 'TracePilot Demo',
          slug: DEMO_WORKSPACE_SLUG,
          isDemo: true,
          createdById: adminUser.id,
        },
      });

      for (const { user, role } of userRecords) {
        await tx.workspaceMember.upsert({
          where: {
            workspaceId_userId: {
              workspaceId: workspace.id,
              userId: user.id,
            },
          },
          update: { role },
          create: {
            workspaceId: workspace.id,
            userId: user.id,
            role,
          },
        });
      }

      const project = await tx.project.upsert({
        where: {
          workspaceId_slug: {
            workspaceId: workspace.id,
            slug: DEMO_PROJECT_SLUG,
          },
        },
        update: {
          name: 'Demo Commerce Platform',
          isDemo: true,
        },
        create: {
          workspaceId: workspace.id,
          name: 'Demo Commerce Platform',
          slug: DEMO_PROJECT_SLUG,
          description: 'Fictional development-only sample project (isDemo: true).',
          isDemo: true,
          createdById: adminUser.id,
        },
      });

      const envs = [
        { name: 'Development', slug: 'development', type: 'DEVELOPMENT' as const },
        { name: 'Staging', slug: 'staging', type: 'STAGING' as const },
        { name: 'Production', slug: 'production', type: 'PRODUCTION' as const },
      ];

      for (const envSpec of envs) {
        await tx.environment.upsert({
          where: {
            projectId_slug: {
              projectId: project.id,
              slug: envSpec.slug,
            },
          },
          update: {
            name: envSpec.name,
            type: envSpec.type,
          },
          create: {
            workspaceId: workspace.id,
            projectId: project.id,
            name: envSpec.name,
            slug: envSpec.slug,
            type: envSpec.type,
          },
        });
      }

      const existingAudit = await tx.auditLog.findFirst({
        where: {
          workspaceId: workspace.id,
          correlationId: SEED_AUDIT_CORRELATION_ID,
        },
      });

      if (!existingAudit) {
        await tx.auditLog.create({
          data: {
            workspaceId: workspace.id,
            actorUserId: null,
            action: 'workspace.demo_seeded',
            resourceType: 'workspace',
            resourceId: workspace.id,
            correlationId: SEED_AUDIT_CORRELATION_ID,
            metadata: {
              isDemo: true,
              environmentCount: envs.length,
              memberCount: userRecords.length,
            },
          },
        });
      }
    });

    process.stdout.write(`Seed complete for database "${dbName}" (idempotent demo data).\n`);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

const isMainModule =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    process.stderr.write('DATABASE_URL is required to run the seed script.\n');
    process.exit(1);
  }
  runSeed(databaseUrl).catch((err) => {
    process.stderr.write(`Seed failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
