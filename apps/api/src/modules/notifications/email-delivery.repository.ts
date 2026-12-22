import type { EmailDeliveryType } from '../../generated/prisma/enums.js';
import type { DbClient } from '../users/user.repository.js';

export interface CreateEmailDeliveryInput {
  userId: string;
  type: EmailDeliveryType;
  correlationId: string;
  expiresAt: Date;
}

export function createEmailDeliveryRepository() {
  return {
    async create(db: DbClient, input: CreateEmailDeliveryInput) {
      return db.emailDelivery.create({
        data: {
          userId: input.userId,
          type: input.type,
          status: 'PENDING',
          correlationId: input.correlationId,
          expiresAt: input.expiresAt,
        },
      });
    },

    async cancelPendingForUser(db: DbClient, userId: string, type: EmailDeliveryType) {
      return db.emailDelivery.updateMany({
        where: {
          userId,
          type,
          status: 'PENDING',
        },
        data: {
          status: 'CANCELLED',
          lastError: 'Superseded by newer request',
        },
      });
    },
  };
}

export type EmailDeliveryRepository = ReturnType<typeof createEmailDeliveryRepository>;
