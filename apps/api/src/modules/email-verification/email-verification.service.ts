import type { Logger } from 'pino';
import { InvalidOrExpiredTokenError, ServiceUnavailableError } from '../../lib/errors.js';
import { isDatabaseUnavailableError } from '../../lib/prisma-errors.js';
import { hashRefreshToken, isValidRefreshTokenFormat } from '../../lib/refresh-token.js';
import type { EmailQueueProducer } from '../notifications/email-queue.producer.js';
import type { UserRepository } from '../users/user.repository.js';
import type { EmailVerificationRepository } from './email-verification.repository.js';

export const RESEND_GENERIC_MESSAGE =
  'If the account is eligible, a verification email will be sent.';

export interface AccountRateLimiter {
  enforce: (normalizedEmail: string) => Promise<void>;
}

export function createEmailVerificationService(deps: {
  verificationRepository: EmailVerificationRepository;
  userRepository: UserRepository;
  prisma: import('../../lib/prisma.js').PrismaClient;
  emailQueueProducer: EmailQueueProducer;
  resendAccountLimiter: AccountRateLimiter;
  verificationTtlMinutes: number;
  logger: Logger;
}) {
  return {
    async verifyEmail(params: {
      token: string;
      requestId: string;
    }): Promise<{ success: true; message: string; requestId: string }> {
      if (!isValidRefreshTokenFormat(params.token)) {
        throw new InvalidOrExpiredTokenError('The verification link is invalid or expired.');
      }

      const tokenHash = hashRefreshToken(params.token);
      let outcome: 'verified' | 'invalid';
      try {
        outcome = await deps.verificationRepository.consumeVerificationToken({
          tokenHash,
          correlationId: params.requestId,
        });
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }

      if (outcome !== 'verified') {
        throw new InvalidOrExpiredTokenError('The verification link is invalid or expired.');
      }

      deps.logger.info(
        { requestId: params.requestId, event: 'auth.email.verified' },
        'Email verified successfully',
      );

      return {
        success: true,
        message: 'Email verified successfully.',
        requestId: params.requestId,
      };
    },

    async resendVerification(params: {
      emailNormalized: string;
      requestId: string;
    }): Promise<{ success: true; message: string; requestId: string }> {
      await deps.resendAccountLimiter.enforce(params.emailNormalized);

      let user;
      try {
        user = await deps.userRepository.findByNormalizedEmail(deps.prisma, params.emailNormalized);
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }

      // Only deliver for active, unverified accounts; return identical generic 202 always.
      if (user && user.status === 'ACTIVE' && user.emailVerifiedAt === null) {
        const expiresAt = new Date(Date.now() + deps.verificationTtlMinutes * 60_000);
        let delivery;
        try {
          delivery = await deps.verificationRepository.createResendVerificationDelivery({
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
          type: 'VERIFY_EMAIL',
          correlationId: params.requestId,
        });
      }

      return {
        success: true,
        message: RESEND_GENERIC_MESSAGE,
        requestId: params.requestId,
      };
    },
  };
}

export type EmailVerificationService = ReturnType<typeof createEmailVerificationService>;
