import type { PrismaClient } from '../../lib/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { AUDIT_ACTIONS } from '../audit/audit.service.js';
import type { EmailDeliveryRepository } from '../notifications/email-delivery.repository.js';

interface LockedResetTokenRow {
  id: string;
  user_id: string;
  expires_at: Date;
  consumed_at: Date | null;
  user_status: string;
  password_hash: string;
}

export function createPasswordResetRepository(deps: {
  prisma: PrismaClient;
  emailDeliveryRepository: EmailDeliveryRepository;
  auditService: AuditService;
}) {
  const { prisma, emailDeliveryRepository, auditService } = deps;

  return {
    async createResetDelivery(params: { userId: string; correlationId: string; expiresAt: Date }) {
      return prisma.$transaction(async (tx) => {
        await emailDeliveryRepository.cancelPendingForUser(tx, params.userId, 'RESET_PASSWORD');
        const delivery = await emailDeliveryRepository.create(tx, {
          userId: params.userId,
          type: 'RESET_PASSWORD',
          correlationId: params.correlationId,
          expiresAt: params.expiresAt,
        });
        await auditService.record(tx, {
          workspaceId: null,
          actorUserId: params.userId,
          action: AUDIT_ACTIONS.AUTH_PASSWORD_RESET_REQUESTED,
          resourceType: 'email_delivery',
          resourceId: delivery.id,
          correlationId: params.correlationId,
          metadata: { type: 'RESET_PASSWORD' },
        });
        return delivery;
      });
    },

    async findValidTokenForCheck(tokenHash: string) {
      const now = new Date();
      return prisma.passwordResetToken.findFirst({
        where: {
          tokenHash,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        include: {
          user: {
            select: { id: true, status: true, passwordHash: true },
          },
        },
      });
    },

    /**
     * Atomically consumes reset token, updates password hash, invalidates all remaining
     * reset tokens, revokes EVERY session + refresh token, records audit, and creates
     * a PASSWORD_CHANGED outbox delivery.
     *
     * Locks both `password_reset_tokens` and `users` FOR UPDATE so concurrent resets
     * and concurrent logins/refreshes cannot create surviving stale sessions.
     */
    async executePasswordReset(params: {
      tokenHash: string;
      newPasswordHash: string;
      correlationId: string;
      notificationExpiresAt: Date;
    }): Promise<
      { outcome: 'reset'; userId: string; notificationDeliveryId: string } | { outcome: 'invalid' }
    > {
      return prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<LockedResetTokenRow[]>`
          SELECT
            prt.id,
            prt.user_id,
            prt.expires_at,
            prt.consumed_at,
            u.status AS user_status,
            u.password_hash
          FROM password_reset_tokens prt
          INNER JOIN users u ON u.id = prt.user_id
          WHERE prt.token_hash = ${params.tokenHash}
          FOR UPDATE OF prt, u
        `;

        const row = rows[0];
        const now = new Date();
        if (
          !row ||
          row.consumed_at !== null ||
          row.expires_at <= now ||
          row.user_status !== 'ACTIVE' ||
          !row.password_hash.startsWith('$argon2id$')
        ) {
          return { outcome: 'invalid' };
        }

        // Invalidate ALL unconsumed reset tokens for this user (including the current one).
        await tx.passwordResetToken.updateMany({
          where: { userId: row.user_id, consumedAt: null },
          data: { consumedAt: now },
        });

        await emailDeliveryRepository.cancelPendingForUser(tx, row.user_id, 'RESET_PASSWORD');

        await tx.user.update({
          where: { id: row.user_id },
          data: { passwordHash: params.newPasswordHash },
        });

        // Revoke ALL active sessions and associated refresh tokens atomically.
        const userSessions = await tx.session.findMany({
          where: { userId: row.user_id, revokedAt: null },
          select: { id: true },
        });
        if (userSessions.length > 0) {
          const sessionIds = userSessions.map((s) => s.id);
          await tx.refreshToken.updateMany({
            where: { sessionId: { in: sessionIds }, revokedAt: null },
            data: { revokedAt: now },
          });
          await tx.session.updateMany({
            where: { id: { in: sessionIds }, revokedAt: null },
            data: { revokedAt: now, revocationReason: 'password_reset' },
          });
        }

        await auditService.record(tx, {
          workspaceId: null,
          actorUserId: row.user_id,
          action: AUDIT_ACTIONS.AUTH_PASSWORD_RESET_COMPLETED,
          resourceType: 'user',
          resourceId: row.user_id,
          correlationId: params.correlationId,
          metadata: { revokedSessionCount: userSessions.length },
        });

        const notificationDelivery = await emailDeliveryRepository.create(tx, {
          userId: row.user_id,
          type: 'PASSWORD_CHANGED',
          correlationId: params.correlationId,
          expiresAt: params.notificationExpiresAt,
        });

        return {
          outcome: 'reset',
          userId: row.user_id,
          notificationDeliveryId: notificationDelivery.id,
        };
      });
    },
  };
}

export type PasswordResetRepository = ReturnType<typeof createPasswordResetRepository>;
