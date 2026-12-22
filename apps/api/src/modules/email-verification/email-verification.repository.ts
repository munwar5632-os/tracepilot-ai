import type { PrismaClient } from '../../lib/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { AUDIT_ACTIONS } from '../audit/audit.service.js';
import type { EmailDeliveryRepository } from '../notifications/email-delivery.repository.js';

interface LockedVerificationRow {
  id: string;
  user_id: string;
  expires_at: Date;
  consumed_at: Date | null;
  user_status: string;
  email_verified_at: Date | null;
}

export function createEmailVerificationRepository(deps: {
  prisma: PrismaClient;
  emailDeliveryRepository: EmailDeliveryRepository;
  auditService: AuditService;
}) {
  const { prisma, emailDeliveryRepository, auditService } = deps;

  return {
    /**
     * Atomically verifies an email address using PostgreSQL row-level locking (`FOR UPDATE`).
     * Prevents concurrent consumption of the same verification token.
     */
    async consumeVerificationToken(params: {
      tokenHash: string;
      correlationId: string;
    }): Promise<'verified' | 'invalid'> {
      return prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<LockedVerificationRow[]>`
          SELECT
            evt.id,
            evt.user_id,
            evt.expires_at,
            evt.consumed_at,
            u.status AS user_status,
            u.email_verified_at
          FROM email_verification_tokens evt
          INNER JOIN users u ON u.id = evt.user_id
          WHERE evt.token_hash = ${params.tokenHash}
          FOR UPDATE OF evt, u
        `;

        const row = rows[0];
        const now = new Date();
        if (
          !row ||
          row.consumed_at !== null ||
          row.expires_at <= now ||
          row.user_status !== 'ACTIVE'
        ) {
          return 'invalid';
        }

        // Mark this token and all remaining unconsumed verification tokens consumed.
        await tx.emailVerificationToken.updateMany({
          where: { userId: row.user_id, consumedAt: null },
          data: { consumedAt: now },
        });

        await emailDeliveryRepository.cancelPendingForUser(tx, row.user_id, 'VERIFY_EMAIL');

        if (row.email_verified_at === null) {
          await tx.user.update({
            where: { id: row.user_id },
            data: { emailVerifiedAt: now },
          });
        }

        await auditService.record(tx, {
          workspaceId: null,
          actorUserId: row.user_id,
          action: AUDIT_ACTIONS.AUTH_EMAIL_VERIFIED,
          resourceType: 'user',
          resourceId: row.user_id,
          correlationId: params.correlationId,
          metadata: { verified: true },
        });

        return 'verified';
      });
    },

    async createResendVerificationDelivery(params: {
      userId: string;
      correlationId: string;
      expiresAt: Date;
    }) {
      return prisma.$transaction(async (tx) => {
        await emailDeliveryRepository.cancelPendingForUser(tx, params.userId, 'VERIFY_EMAIL');
        const delivery = await emailDeliveryRepository.create(tx, {
          userId: params.userId,
          type: 'VERIFY_EMAIL',
          correlationId: params.correlationId,
          expiresAt: params.expiresAt,
        });
        await auditService.record(tx, {
          workspaceId: null,
          actorUserId: params.userId,
          action: AUDIT_ACTIONS.AUTH_VERIFICATION_RESENT,
          resourceType: 'email_delivery',
          resourceId: delivery.id,
          correlationId: params.correlationId,
          metadata: { type: 'VERIFY_EMAIL' },
        });
        return delivery;
      });
    },
  };
}

export type EmailVerificationRepository = ReturnType<typeof createEmailVerificationRepository>;
