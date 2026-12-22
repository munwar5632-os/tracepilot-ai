import type { PrismaClient } from '../../lib/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { AUDIT_ACTIONS } from '../audit/audit.service.js';
import type { EmailDeliveryRepository } from '../notifications/email-delivery.repository.js';
import type { SessionRepository } from '../sessions/session.repository.js';
import type { UserRepository } from '../users/user.repository.js';
import type { WorkspaceRepository } from '../workspaces/workspace.repository.js';

export interface AtomicRegistrationParams {
  fullName: string;
  email: string;
  emailNormalized: string;
  passwordHash: string;
  workspaceName: string;
  workspaceSlug: string;
  verificationExpiresAt: Date;
  correlationId: string;
}

export interface AtomicLoginSessionParams {
  userId: string;
  expectedPasswordHash: string;
  sessionId: string;
  familyId: string;
  refreshTokenHash: string;
  deviceName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  loginAt: Date;
  sessionExpiresAt: Date;
  refreshTokenExpiresAt: Date;
  correlationId: string;
}

export function createAuthRepository(deps: {
  prisma: PrismaClient;
  userRepository: UserRepository;
  workspaceRepository: WorkspaceRepository;
  sessionRepository: SessionRepository;
  emailDeliveryRepository: EmailDeliveryRepository;
  auditService: AuditService;
}) {
  const {
    prisma,
    userRepository,
    workspaceRepository,
    sessionRepository,
    emailDeliveryRepository,
    auditService,
  } = deps;

  return {
    async findUserById(userId: string) {
      return userRepository.findById(prisma, userId);
    },

    async findUserByNormalizedEmail(emailNormalized: string) {
      return userRepository.findByNormalizedEmail(prisma, emailNormalized);
    },

    async registerUserWithPersonalWorkspace(params: AtomicRegistrationParams) {
      return prisma.$transaction(async (tx) => {
        const user = await userRepository.create(tx, {
          fullName: params.fullName,
          email: params.email,
          emailNormalized: params.emailNormalized,
          passwordHash: params.passwordHash,
        });

        const workspace = await workspaceRepository.createWorkspace(tx, {
          name: params.workspaceName,
          slug: params.workspaceSlug,
          createdById: user.id,
          isDemo: false,
        });

        const membership = await workspaceRepository.addMember(tx, {
          workspaceId: workspace.id,
          userId: user.id,
          role: 'ADMIN',
        });

        const verificationDelivery = await emailDeliveryRepository.create(tx, {
          userId: user.id,
          type: 'VERIFY_EMAIL',
          correlationId: params.correlationId,
          expiresAt: params.verificationExpiresAt,
        });

        await auditService.record(tx, {
          workspaceId: workspace.id,
          actorUserId: user.id,
          action: AUDIT_ACTIONS.AUTH_REGISTERED,
          resourceType: 'user',
          resourceId: user.id,
          correlationId: params.correlationId,
          metadata: { phase: '2B' },
        });

        await auditService.record(tx, {
          workspaceId: workspace.id,
          actorUserId: user.id,
          action: AUDIT_ACTIONS.AUTH_EMAIL_VERIFICATION_REQUESTED,
          resourceType: 'email_delivery',
          resourceId: verificationDelivery.id,
          correlationId: params.correlationId,
          metadata: { trigger: 'register' },
        });

        await auditService.record(tx, {
          workspaceId: workspace.id,
          actorUserId: user.id,
          action: AUDIT_ACTIONS.WORKSPACE_CREATED,
          resourceType: 'workspace',
          resourceId: workspace.id,
          correlationId: params.correlationId,
          metadata: { slug: workspace.slug, personal: true },
        });

        await auditService.record(tx, {
          workspaceId: workspace.id,
          actorUserId: user.id,
          action: AUDIT_ACTIONS.WORKSPACE_MEMBER_ADDED,
          resourceType: 'workspace_member',
          resourceId: membership.id,
          correlationId: params.correlationId,
          metadata: { role: 'ADMIN' },
        });

        return { user, workspace, membership, verificationDelivery };
      });
    },

    /**
     * Atomically creates a session & refresh token ONLY if the user's passwordHash
     * and ACTIVE status still match what was verified (prevents concurrent password
     * reset from allowing a stale login to create a surviving session).
     */
    async createLoginSession(params: AtomicLoginSessionParams) {
      return prisma.$transaction(async (tx) => {
        const updated = await tx.user.updateMany({
          where: {
            id: params.userId,
            status: 'ACTIVE',
            passwordHash: params.expectedPasswordHash,
          },
          data: { lastLoginAt: params.loginAt },
        });

        if (updated.count !== 1) {
          return null;
        }

        const user = await userRepository.findById(tx, params.userId);
        if (!user) {
          return null;
        }

        const { session } = await sessionRepository.createSessionWithRefreshToken(tx, {
          sessionId: params.sessionId,
          userId: params.userId,
          familyId: params.familyId,
          refreshTokenHash: params.refreshTokenHash,
          deviceName: params.deviceName,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
          sessionExpiresAt: params.sessionExpiresAt,
          refreshTokenExpiresAt: params.refreshTokenExpiresAt,
        });

        await auditService.record(tx, {
          workspaceId: null,
          actorUserId: user.id,
          action: AUDIT_ACTIONS.AUTH_SESSION_CREATED,
          resourceType: 'session',
          resourceId: session.id,
          correlationId: params.correlationId,
          metadata: { authenticatedSession: true },
        });

        await auditService.record(tx, {
          workspaceId: null,
          actorUserId: user.id,
          action: AUDIT_ACTIONS.AUTH_LOGIN_SUCCEEDED,
          resourceType: 'user',
          resourceId: user.id,
          correlationId: params.correlationId,
          metadata: { sessionId: session.id, authenticatedSession: true },
        });

        return { user, session };
      });
    },

    async recordLoginFailure(params: {
      actorUserId?: string | null;
      correlationId: string;
      reason: string;
    }) {
      return auditService.record(prisma, {
        workspaceId: null,
        actorUserId: params.actorUserId ?? null,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        resourceType: 'auth',
        resourceId: params.actorUserId ?? null,
        correlationId: params.correlationId,
        metadata: { reason: params.reason },
      });
    },
  };
}

export type AuthRepository = ReturnType<typeof createAuthRepository>;
