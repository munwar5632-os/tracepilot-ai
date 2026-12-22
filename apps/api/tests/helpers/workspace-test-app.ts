import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import type { RequestHandler } from 'express';
import pg from 'pg';
import pino from 'pino';
import { createApp } from '../../src/app.js';
import { createAuthorizationService } from '../../src/authorization/authorization.service.js';
import { createJwtService } from '../../src/lib/jwt.js';
import { createPrismaClient, type PrismaClient } from '../../src/lib/prisma.js';
import { createAuthenticateMiddleware } from '../../src/middleware/authenticate.js';
import { createRequireWorkspaceAccess } from '../../src/middleware/require-workspace-access.js';
import { createAuditController } from '../../src/modules/audit/audit.controller.js';
import { createAuditRepository } from '../../src/modules/audit/audit.repository.js';
import { createAuditService } from '../../src/modules/audit/audit.service.js';
import { createEnvironmentRepository } from '../../src/modules/environments/environment.repository.js';
import { createEnvironmentService } from '../../src/modules/environments/environment.service.js';
import { createMemberRepository } from '../../src/modules/members/member.repository.js';
import { createMemberService } from '../../src/modules/members/member.service.js';
import { createProjectRepository } from '../../src/modules/projects/project.repository.js';
import { createProjectService } from '../../src/modules/projects/project.service.js';
import { createSessionRepository } from '../../src/modules/sessions/session.repository.js';
import { createWorkspaceRepository } from '../../src/modules/workspaces/workspace.repository.js';
import { createWorkspaceRouter } from '../../src/modules/workspaces/workspace.routes.js';
import { createWorkspaceService } from '../../src/modules/workspaces/workspace.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

export function resolveTestDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  if (explicit) return explicit;
  const devUrl = process.env.DATABASE_URL;
  if (!devUrl) throw new Error('DATABASE_URL or TEST_DATABASE_URL required');
  const url = new URL(devUrl);
  url.pathname = '/tracepilot_test';
  return url.toString();
}

export function assertSafeTestDatabase(databaseUrl: string): void {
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

export const TEST_JWT_SECRET = 'phase2e-rbac-workspace-jwt-secret-min-32-bytes!';
export const ALLOWED_ORIGIN = 'http://127.0.0.1:5174';

export function createTestDb() {
  const databaseUrl = resolveTestDatabaseUrl();
  assertSafeTestDatabase(databaseUrl);
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
  const prisma = createPrismaClient(pool);
  return { databaseUrl, pool, prisma };
}

export function createTestJwt() {
  return createJwtService({
    secret: TEST_JWT_SECRET,
    issuer: 'tracepilot-api',
    audience: 'tracepilot-web',
    ttlSeconds: 900,
  });
}

export function buildWorkspaceTestApp(params: {
  prisma: PrismaClient;
  rateLimiter?: RequestHandler;
}) {
  const logger = pino({ level: 'silent' });
  const jwtService = createTestJwt();
  const auditService = createAuditService(createAuditRepository());
  const sessionRepository = createSessionRepository({ prisma: params.prisma, auditService });
  const authorizationService = createAuthorizationService(params.prisma);
  const authenticate = createAuthenticateMiddleware({ jwtService, sessionRepository });
  const requireWorkspaceAccess = createRequireWorkspaceAccess(authorizationService);

  const workspaceRouter = createWorkspaceRouter({
    workspaceService: createWorkspaceService({
      prisma: params.prisma,
      workspaceRepository: createWorkspaceRepository(),
      authorizationService,
      auditService,
    }),
    memberService: createMemberService({
      prisma: params.prisma,
      memberRepository: createMemberRepository(),
      authorizationService,
      auditService,
    }),
    projectService: createProjectService({
      prisma: params.prisma,
      projectRepository: createProjectRepository(),
      authorizationService,
      auditService,
    }),
    environmentService: createEnvironmentService({
      prisma: params.prisma,
      environmentRepository: createEnvironmentRepository(),
      authorizationService,
      auditService,
    }),
    auditController: createAuditController(params.prisma, auditService),
    authenticate,
    requireWorkspaceAccess,
    rateLimiter: params.rateLimiter,
  });

  const app = createApp({
    env: {
      NODE_ENV: 'test',
      corsOriginsList: [ALLOWED_ORIGIN],
      REQUEST_BODY_LIMIT: '1mb',
    },
    logger,
    healthProviders: {
      checkDatabase: async () => ({
        postgresql: { status: 'up', required: true, latencyMs: 1 },
        pgvector: { status: 'up', required: true, latencyMs: 1, version: '0.8.6' },
      }),
      checkRedis: async () => ({ status: 'up', required: true, latencyMs: 1 }),
      checkAiService: async () => ({ status: 'up', required: false, latencyMs: 1 }),
    },
    workspaceRouter,
  });

  return { app, jwtService, auditService };
}

export interface FixtureUser {
  id: string;
  email: string;
  fullName: string;
  token: string;
  sessionId: string;
}

export async function seedVerifiedUserWithSession(
  prisma: PrismaClient,
  jwtService: ReturnType<typeof createTestJwt>,
  options: {
    label: string;
    verified?: boolean;
    status?: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  },
): Promise<FixtureUser> {
  const email = `${options.label}-${crypto.randomUUID().slice(0, 8)}@tracepilot.test`;
  const user = await prisma.user.create({
    data: {
      fullName: `Fixture ${options.label}`,
      email,
      emailNormalized: email.toLowerCase(),
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fixtureSaltOnly$nonLoginHash',
      emailVerifiedAt: options.verified === false ? null : new Date(),
      status: options.status ?? 'ACTIVE',
    },
  });

  const session = await prisma.session.create({
    data: {
      userId: user.id,
      deviceName: 'Test Harness',
      expiresAt: new Date(Date.now() + 3600_000),
    },
  });

  const signed = await jwtService.signAccessToken({
    userId: user.id,
    sessionId: session.id,
  });

  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    token: signed.token,
    sessionId: session.id,
  };
}

export async function seedWorkspaceWithMember(
  prisma: PrismaClient,
  ownerUserId: string,
  name: string,
) {
  const slug = `ws-${crypto.randomUUID().slice(0, 12)}`;
  const workspace = await prisma.workspace.create({
    data: { name, slug, createdById: ownerUserId },
  });
  const membership = await prisma.workspaceMember.create({
    data: { workspaceId: workspace.id, userId: ownerUserId, role: 'ADMIN' },
  });
  return { workspace, membership };
}
