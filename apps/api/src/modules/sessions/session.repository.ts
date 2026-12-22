import type { PrismaClient } from '../../lib/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { AUDIT_ACTIONS } from '../audit/audit.service.js';
import type { DbClient } from '../users/user.repository.js';
import type { RefreshRotationResult } from './session.types.js';

interface LockedTokenRow {
  id: string;
  session_id: string;
  family_id: string;
  expires_at: Date;
  used_at: Date | null;
  revoked_at: Date | null;
  replaced_by_token_id: string | null;
  user_id: string;
  session_expires_at: Date;
  session_revoked_at: Date | null;
  user_status: string;
  full_name: string;
  email: string;
  email_verified_at: Date | null;
}

export interface CreateSessionWithRefreshTokenInput {
  sessionId: string;
  userId: string;
  familyId: string;
  refreshTokenHash: string;
  deviceName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  sessionExpiresAt: Date;
  refreshTokenExpiresAt: Date;
}

export function createSessionRepository(deps: {
  prisma: PrismaClient;
  auditService: AuditService;
}) {
  const { prisma, auditService } = deps;

  return {
    async createSessionWithRefreshToken(db: DbClient, input: CreateSessionWithRefreshTokenInput) {
      const session = await db.session.create({
        data: {
          id: input.sessionId,
          userId: input.userId,
          deviceName: input.deviceName,
          ipAddress: input.ipAddress,
          userAgent: input.userAgent,
          expiresAt: input.sessionExpiresAt,
        },
      });

      const refreshToken = await db.refreshToken.create({
        data: {
          sessionId: session.id,
          tokenHash: input.refreshTokenHash,
          familyId: input.familyId,
          expiresAt: input.refreshTokenExpiresAt,
        },
      });

      return { session, refreshToken };
    },

    async findSessionWithUser(sessionId: string) {
      return prisma.session.findUnique({
        where: { id: sessionId },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              emailVerifiedAt: true,
              status: true,
              createdAt: true,
            },
          },
        },
      });
    },

    async findActiveSessionsForUser(userId: string, now: Date) {
      return prisma.session.findMany({
        where: {
          userId,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        orderBy: { lastActivityAt: 'desc' },
      });
    },

    /**
     * Atomically rotates a refresh token using PostgreSQL row-level locking (`FOR UPDATE`).
     * IMPORTANT: On reuse detection, revokes the token family + session and RETURNS
     * `{ outcome: 'reused' }` instead of throwing, guaranteeing the revocation COMMITS.
     */
    async rotateRefreshToken(params: {
      presentedTokenHash: string;
      newTokenHash: string;
      refreshTokenTtlSeconds: number;
      correlationId: string;
    }): Promise<RefreshRotationResult> {
      return prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<LockedTokenRow[]>`
          SELECT
            rt.id,
            rt.session_id,
            rt.family_id,
            rt.expires_at,
            rt.used_at,
            rt.revoked_at,
            rt.replaced_by_token_id,
            s.user_id,
            s.expires_at AS session_expires_at,
            s.revoked_at AS session_revoked_at,
            u.status AS user_status,
            u.full_name,
            u.email,
            u.email_verified_at
          FROM refresh_tokens rt
          INNER JOIN sessions s ON s.id = rt.session_id
          INNER JOIN users u ON u.id = s.user_id
          WHERE rt.token_hash = ${params.presentedTokenHash}
          FOR UPDATE OF rt, s
        `;

        const row = rows[0];
        if (!row) {
          return { outcome: 'invalid' };
        }

        const now = new Date();

        // Replay / reuse detection: an already consumed token was presented again.
        if (row.used_at !== null || row.replaced_by_token_id !== null) {
          await tx.refreshToken.updateMany({
            where: { familyId: row.family_id, revokedAt: null },
            data: { revokedAt: now },
          });
          await tx.session.updateMany({
            where: { id: row.session_id, revokedAt: null },
            data: { revokedAt: now, revocationReason: 'refresh_token_reuse_detected' },
          });
          await auditService.record(tx, {
            workspaceId: null,
            actorUserId: row.user_id,
            action: AUDIT_ACTIONS.AUTH_REFRESH_REUSE_DETECTED,
            resourceType: 'session',
            resourceId: row.session_id,
            correlationId: params.correlationId,
            metadata: { familyRevoked: true },
          });
          // Commit revocation by returning instead of throwing.
          return {
            outcome: 'reused',
            userId: row.user_id,
            sessionId: row.session_id,
            familyId: row.family_id,
          };
        }

        // Standard invalid checks (expired, revoked, inactive user, expired/revoked session).
        if (
          row.revoked_at !== null ||
          row.session_revoked_at !== null ||
          row.expires_at <= now ||
          row.session_expires_at <= now ||
          row.user_status !== 'ACTIVE'
        ) {
          return { outcome: 'invalid' };
        }

        // Cap replacement refresh token expiry at the session's absolute expiration.
        const maxRefreshExpiry = new Date(now.getTime() + params.refreshTokenTtlSeconds * 1000);
        const newRefreshTokenExpiresAt =
          maxRefreshExpiry < row.session_expires_at ? maxRefreshExpiry : row.session_expires_at;

        const replacement = await tx.refreshToken.create({
          data: {
            sessionId: row.session_id,
            tokenHash: params.newTokenHash,
            familyId: row.family_id,
            expiresAt: newRefreshTokenExpiresAt,
          },
        });

        await tx.refreshToken.update({
          where: { id: row.id },
          data: {
            usedAt: now,
            replacedByTokenId: replacement.id,
          },
        });

        await tx.session.update({
          where: { id: row.session_id },
          data: { lastActivityAt: now },
        });

        await auditService.record(tx, {
          workspaceId: null,
          actorUserId: row.user_id,
          action: AUDIT_ACTIONS.AUTH_TOKEN_REFRESHED,
          resourceType: 'session',
          resourceId: row.session_id,
          correlationId: params.correlationId,
          metadata: { rotated: true },
        });

        return {
          outcome: 'rotated',
          user: {
            id: row.user_id,
            fullName: row.full_name,
            email: row.email,
            emailVerifiedAt: row.email_verified_at,
          },
          sessionId: row.session_id,
          familyId: row.family_id,
          sessionExpiresAt: row.session_expires_at,
          newRefreshTokenExpiresAt,
        };
      });
    },

    async revokeSessionByRefreshTokenHash(params: {
      tokenHash: string;
      reason: string;
      correlationId: string;
    }): Promise<{ revoked: boolean; userId: string | null; sessionId: string | null }> {
      return prisma.$transaction(async (tx) => {
        const token = await tx.refreshToken.findUnique({
          where: { tokenHash: params.tokenHash },
          include: { session: true },
        });

        if (!token) {
          return { revoked: false, userId: null, sessionId: null };
        }

        const now = new Date();
        const sessionAlreadyRevoked = token.session.revokedAt !== null;

        await tx.refreshToken.updateMany({
          where: { sessionId: token.sessionId, revokedAt: null },
          data: { revokedAt: now },
        });

        if (!sessionAlreadyRevoked) {
          await tx.session.update({
            where: { id: token.sessionId },
            data: { revokedAt: now, revocationReason: params.reason },
          });
          await auditService.record(tx, {
            workspaceId: null,
            actorUserId: token.session.userId,
            action: AUDIT_ACTIONS.AUTH_LOGOUT,
            resourceType: 'session',
            resourceId: token.sessionId,
            correlationId: params.correlationId,
            metadata: { reason: params.reason },
          });
        }

        return {
          revoked: !sessionAlreadyRevoked,
          userId: token.session.userId,
          sessionId: token.sessionId,
        };
      });
    },

    async revokeSessionForUser(params: {
      userId: string;
      sessionId: string;
      reason: string;
      correlationId: string;
    }): Promise<boolean> {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.session.findFirst({
          where: {
            id: params.sessionId,
            userId: params.userId,
            revokedAt: null,
          },
        });

        if (!existing) {
          return false;
        }

        const now = new Date();
        await tx.refreshToken.updateMany({
          where: { sessionId: existing.id, revokedAt: null },
          data: { revokedAt: now },
        });

        await tx.session.update({
          where: { id: existing.id },
          data: { revokedAt: now, revocationReason: params.reason },
        });

        await auditService.record(tx, {
          workspaceId: null,
          actorUserId: params.userId,
          action: AUDIT_ACTIONS.AUTH_SESSION_REVOKED,
          resourceType: 'session',
          resourceId: existing.id,
          correlationId: params.correlationId,
          metadata: { reason: params.reason },
        });

        return true;
      });
    },

    async revokeAllSessionsForUser(params: {
      userId: string;
      reason: string;
      correlationId: string;
    }): Promise<number> {
      return prisma.$transaction(async (tx) => {
        const activeSessions = await tx.session.findMany({
          where: { userId: params.userId, revokedAt: null },
          select: { id: true },
        });

        const now = new Date();
        if (activeSessions.length > 0) {
          const ids = activeSessions.map((s) => s.id);
          await tx.refreshToken.updateMany({
            where: { sessionId: { in: ids }, revokedAt: null },
            data: { revokedAt: now },
          });
          await tx.session.updateMany({
            where: { id: { in: ids }, revokedAt: null },
            data: { revokedAt: now, revocationReason: params.reason },
          });
        }

        await auditService.record(tx, {
          workspaceId: null,
          actorUserId: params.userId,
          action: AUDIT_ACTIONS.AUTH_LOGOUT_ALL,
          resourceType: 'user',
          resourceId: params.userId,
          correlationId: params.correlationId,
          metadata: { revokedSessionCount: activeSessions.length },
        });

        return activeSessions.length;
      });
    },
  };
}

export type SessionRepository = ReturnType<typeof createSessionRepository>;
