import type { Logger } from 'pino';
import { InvalidOrExpiredTokenError, ServiceUnavailableError } from '../../lib/errors.js';
import { hashPassword, type PasswordHashOptions } from '../../lib/password.js';
import type { PrismaClient } from '../../lib/prisma.js';
import { isDatabaseUnavailableError } from '../../lib/prisma-errors.js';
import { hashRefreshToken, isValidRefreshTokenFormat } from '../../lib/refresh-token.js';
import type { AccountRateLimiter } from '../email-verification/email-verification.service.js';
import type { EmailQueueProducer } from '../notifications/email-queue.producer.js';
import type { UserRepository } from '../users/user.repository.js';
import type { PasswordResetRepository } from './password-reset.repository.js';

export const FORGOT_PASSWORD_GENERIC_MESSAGE =
  'If the account is eligible, password reset instructions will be sent.';

export function createPasswordResetService(deps: {
  passwordResetRepository: PasswordResetRepository;
  userRepository: UserRepository;
  prisma: PrismaClient;
  emailQueueProducer: EmailQueueProducer;
  forgotAccountLimiter: AccountRateLimiter;
  passwordOptions: PasswordHashOptions;
  resetTtlMinutes: number;
  logger: Logger;
}) {
  return {
    async forgotPassword(params: {
      emailNormalized: string;
      requestId: string;
    }): Promise<{ success: true; message: string; requestId: string }> {
      await deps.forgotAccountLimiter.enforce(params.emailNormalized);

      let user;
      try {
        user = await deps.userRepository.findByNormalizedEmail(deps.prisma, params.emailNormalized);
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }

      // Only active, login-capable (Argon2id) accounts receive reset instructions.
      // Never resets disabled demo accounts or reactivates suspended/deactivated users.
      const isEligible = Boolean(
        user && user.status === 'ACTIVE' && user.passwordHash.startsWith('$argon2id$'),
      );

      if (isEligible && user) {
        const expiresAt = new Date(Date.now() + deps.resetTtlMinutes * 60_000);
        let delivery;
        try {
          delivery = await deps.passwordResetRepository.createResetDelivery({
            userId: user.id,
            correlationId: params.requestId,
            expiresAt,
          });
        } catch (err) {
          if (isDatabaseUnavailableError(err)) {
            throw new ServiceUnavailableError('Database service is temporarily unavailable.');
          }
          throw err;
        }

        await deps.emailQueueProducer.enqueue({
          deliveryId: delivery.id,
          type: 'RESET_PASSWORD',
          correlationId: params.requestId,
        });
      }

      return {
        success: true,
        message: FORGOT_PASSWORD_GENERIC_MESSAGE,
        requestId: params.requestId,
      };
    },

    async resetPassword(params: {
      token: string;
      newPassword: string;
      requestId: string;
    }): Promise<{ success: true; message: string; requestId: string }> {
      if (!isValidRefreshTokenFormat(params.token)) {
        throw new InvalidOrExpiredTokenError('The password reset link is invalid or expired.');
      }

      const tokenHash = hashRefreshToken(params.token);

      // Pre-check before spending CPU hashing the new password.
      let candidate;
      try {
        candidate = await deps.passwordResetRepository.findValidTokenForCheck(tokenHash);
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }

      if (
        !candidate ||
        candidate.user.status !== 'ACTIVE' ||
        !candidate.user.passwordHash.startsWith('$argon2id$')
      ) {
        throw new InvalidOrExpiredTokenError('The password reset link is invalid or expired.');
      }

      // Hash new password outside the DB transaction so Argon2id never holds row locks.
      const newPasswordHash = await hashPassword(params.newPassword, deps.passwordOptions);
      const notificationExpiresAt = new Date(Date.now() + 24 * 60 * 60_000);

      let result;
      try {
        result = await deps.passwordResetRepository.executePasswordReset({
          tokenHash,
          newPasswordHash,
          correlationId: params.requestId,
          notificationExpiresAt,
        });
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }

      if (result.outcome !== 'reset') {
        throw new InvalidOrExpiredTokenError('The password reset link is invalid or expired.');
      }

      await deps.emailQueueProducer.enqueue({
        deliveryId: result.notificationDeliveryId,
        type: 'PASSWORD_CHANGED',
        correlationId: params.requestId,
      });

      deps.logger.info(
        {
          requestId: params.requestId,
          userId: result.userId,
          event: 'auth.password.reset_completed',
        },
        'Password reset completed and all existing sessions revoked',
      );

      return {
        success: true,
        message: 'Password reset successfully. Please sign in with your new password.',
        requestId: params.requestId,
      };
    },
  };
}

export type PasswordResetService = ReturnType<typeof createPasswordResetService>;
