import crypto from 'node:crypto';
import type { Logger } from 'pino';
import {
  InvalidCredentialsError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../../lib/errors.js';
import type { JwtService } from '../../lib/jwt.js';
import {
  getDummyPasswordHash,
  hashPassword,
  verifyPassword,
  type PasswordHashOptions,
} from '../../lib/password.js';
import {
  isDatabaseUnavailableError,
  isEmailUniqueConflict,
  isWorkspaceSlugConflict,
} from '../../lib/prisma-errors.js';
import {
  generateRefreshToken,
  hashRefreshToken,
  isValidRefreshTokenFormat,
} from '../../lib/refresh-token.js';
import type { AccountFailureLimiter } from '../../middleware/rate-limit.js';
import { buildWorkspaceSlugCandidate } from '../../utils/slug.js';
import type { EmailQueueProducer } from '../notifications/email-queue.producer.js';
import type { SessionRepository } from '../sessions/session.repository.js';
import type { SessionService } from '../sessions/session.service.js';
import { mapUserToCurrentDto, mapUserToPublicDto } from './auth.mapper.js';
import type { AuthRepository } from './auth.repository.js';
import type {
  CurrentUserResponseDto,
  GenericAuthSuccessDto,
  LoginCommand,
  LoginResponseDto,
  RefreshResponseDto,
  RegisterCommand,
  RegisterResponseDto,
  SessionsListResponseDto,
} from './auth.types.js';

const MAX_SLUG_RETRIES = 5;

export const REGISTER_GENERIC_MESSAGE = 'Registration request received.';

export interface AuthServiceOptions {
  authRepository: AuthRepository;
  sessionRepository: SessionRepository;
  sessionService: SessionService;
  jwtService: JwtService;
  accountFailureLimiter: AccountFailureLimiter;
  logger: Logger;
  passwordOptions: PasswordHashOptions;
  refreshTokenTtlSeconds: number;
  sessionAbsoluteTtlSeconds: number;
  verificationTtlMinutes: number;
  emailQueueProducer: EmailQueueProducer;
  slugGenerator?: (fullName: string, attempt: number) => string;
}

export interface LoginOutcome {
  body: LoginResponseDto;
  refreshToken: string;
  refreshCookieMaxAgeMs: number;
}

export interface RefreshOutcome {
  body: RefreshResponseDto;
  refreshToken: string;
  refreshCookieMaxAgeMs: number;
}

export function createAuthService(options: AuthServiceOptions) {
  const {
    authRepository,
    sessionRepository,
    sessionService,
    jwtService,
    accountFailureLimiter,
    logger,
    passwordOptions,
    refreshTokenTtlSeconds,
    sessionAbsoluteTtlSeconds,
    verificationTtlMinutes,
    emailQueueProducer,
    slugGenerator = buildWorkspaceSlugCandidate,
  } = options;

  function buildPersonalWorkspaceName(fullName: string): string {
    const trimmed = fullName.trim();
    const candidate = `${trimmed}'s Workspace`;
    return candidate.length <= 120 ? candidate : 'Personal Workspace';
  }

  return {
    async register(command: RegisterCommand): Promise<RegisterResponseDto> {
      // Hash password outside the DB transaction so CPU-intensive Argon2id never holds locks.
      const passwordHash = await hashPassword(command.password, passwordOptions);
      const workspaceName = buildPersonalWorkspaceName(command.fullName);

      for (let attempt = 0; attempt < MAX_SLUG_RETRIES; attempt += 1) {
        const workspaceSlug = slugGenerator(command.fullName, attempt);
        const verificationExpiresAt = new Date(Date.now() + verificationTtlMinutes * 60_000);
        try {
          const registered = await authRepository.registerUserWithPersonalWorkspace({
            fullName: command.fullName,
            email: command.email,
            emailNormalized: command.emailNormalized,
            passwordHash,
            workspaceName,
            workspaceSlug,
            verificationExpiresAt,
            correlationId: command.requestId,
          });

          // Enqueue outside transaction; outbox sweeper guarantees eventual retry if Redis is down.
          await emailQueueProducer.enqueue({
            deliveryId: registered.verificationDelivery.id,
            type: 'VERIFY_EMAIL',
            correlationId: command.requestId,
          });

          logger.info(
            { requestId: command.requestId, event: 'auth.register.created' },
            'User registered with personal workspace',
          );

          return {
            success: true,
            message: REGISTER_GENERIC_MESSAGE,
            requestId: command.requestId,
          };
        } catch (err) {
          if (isEmailUniqueConflict(err)) {
            logger.info(
              { requestId: command.requestId, event: 'auth.register.duplicate' },
              'Registration request received for existing account',
            );
            return {
              success: true,
              message: REGISTER_GENERIC_MESSAGE,
              requestId: command.requestId,
            };
          }

          if (isWorkspaceSlugConflict(err) && attempt < MAX_SLUG_RETRIES - 1) {
            logger.warn(
              { requestId: command.requestId, attempt },
              'Workspace slug collision; retrying registration transaction',
            );
            continue;
          }

          if (isDatabaseUnavailableError(err)) {
            throw new ServiceUnavailableError('Database service is temporarily unavailable.');
          }

          throw err;
        }
      }

      throw new Error('Unable to generate a unique workspace slug after bounded retries');
    },

    async login(command: LoginCommand): Promise<LoginOutcome> {
      await accountFailureLimiter.assertNotLimited(command.emailNormalized);

      let user;
      try {
        user = await authRepository.findUserByNormalizedEmail(command.emailNormalized);
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }

      // Always execute a real Argon2id verification to reduce timing differences.
      const isLoginCapable = Boolean(user && user.passwordHash.startsWith('$argon2id$'));
      const hashToCheck =
        isLoginCapable && user ? user.passwordHash : await getDummyPasswordHash(passwordOptions);
      const passwordMatches = await verifyPassword(hashToCheck, command.password);
      const isAccountActive = Boolean(user && user.status === 'ACTIVE');

      if (!user || !isLoginCapable || !passwordMatches || !isAccountActive) {
        await accountFailureLimiter.recordFailure(command.emailNormalized);
        try {
          await authRepository.recordLoginFailure({
            actorUserId: user?.id ?? null,
            correlationId: command.requestId,
            reason: !user
              ? 'unknown_account'
              : !isLoginCapable
                ? 'non_login_account'
                : !passwordMatches
                  ? 'bad_password'
                  : 'inactive_account',
          });
        } catch (auditErr) {
          logger.warn(
            {
              requestId: command.requestId,
              errName: auditErr instanceof Error ? auditErr.name : 'UnknownError',
            },
            'Failed to persist login failure audit log',
          );
        }

        throw new InvalidCredentialsError();
      }

      await accountFailureLimiter.reset(command.emailNormalized);

      const now = new Date();
      const sessionId = crypto.randomUUID();
      const familyId = crypto.randomUUID();
      const { rawToken, tokenHash } = generateRefreshToken();
      const sessionExpiresAt = new Date(now.getTime() + sessionAbsoluteTtlSeconds * 1000);
      const refreshMaxExpiry = new Date(now.getTime() + refreshTokenTtlSeconds * 1000);
      const refreshTokenExpiresAt =
        refreshMaxExpiry < sessionExpiresAt ? refreshMaxExpiry : sessionExpiresAt;

      // Sign access token before commit so if signing fails, no session is created.
      const signedAccess = await jwtService.signAccessToken({
        userId: user.id,
        sessionId,
      });

      let created;
      try {
        created = await authRepository.createLoginSession({
          userId: user.id,
          expectedPasswordHash: user.passwordHash,
          sessionId,
          familyId,
          refreshTokenHash: tokenHash,
          deviceName: command.deviceName,
          ipAddress: command.ipAddress,
          userAgent: command.userAgent,
          loginAt: now,
          sessionExpiresAt,
          refreshTokenExpiresAt,
          correlationId: command.requestId,
        });
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }

      if (!created) {
        // Concurrent password reset or status change invalidated verified credentials mid-flight.
        throw new InvalidCredentialsError();
      }

      logger.info(
        {
          requestId: command.requestId,
          userId: created.user.id,
          sessionId: created.session.id,
          event: 'auth.login.succeeded',
        },
        'Authenticated session created',
      );

      return {
        body: {
          success: true,
          message: 'Login successful.',
          data: {
            user: mapUserToPublicDto(created.user),
            accessToken: signedAccess.token,
            tokenType: 'Bearer',
            expiresIn: signedAccess.expiresIn,
            authenticatedSession: true,
          },
          requestId: command.requestId,
        },
        refreshToken: rawToken,
        refreshCookieMaxAgeMs: Math.max(0, refreshTokenExpiresAt.getTime() - now.getTime()),
      };
    },

    async refresh(params: {
      rawRefreshToken: unknown;
      requestId: string;
    }): Promise<RefreshOutcome> {
      if (!isValidRefreshTokenFormat(params.rawRefreshToken)) {
        throw new UnauthorizedError('Invalid or expired session.');
      }

      const presentedTokenHash = hashRefreshToken(params.rawRefreshToken);
      const replacement = generateRefreshToken();

      let result;
      try {
        result = await sessionRepository.rotateRefreshToken({
          presentedTokenHash,
          newTokenHash: replacement.tokenHash,
          refreshTokenTtlSeconds,
          correlationId: params.requestId,
        });
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }

      if (result.outcome === 'reused') {
        logger.warn(
          {
            requestId: params.requestId,
            userId: result.userId,
            sessionId: result.sessionId,
            event: 'auth.refresh.reuse_detected',
          },
          'Refresh token reuse detected; token family and session revoked',
        );
        throw new UnauthorizedError('Invalid or expired session.');
      }

      if (result.outcome === 'invalid') {
        throw new UnauthorizedError('Invalid or expired session.');
      }

      const signedAccess = await jwtService.signAccessToken({
        userId: result.user.id,
        sessionId: result.sessionId,
      });

      logger.info(
        {
          requestId: params.requestId,
          userId: result.user.id,
          sessionId: result.sessionId,
          event: 'auth.refresh.rotated',
        },
        'Refresh token rotated',
      );

      return {
        body: {
          success: true,
          message: 'Token refreshed.',
          data: {
            user: mapUserToPublicDto(result.user),
            accessToken: signedAccess.token,
            tokenType: 'Bearer',
            expiresIn: signedAccess.expiresIn,
            authenticatedSession: true,
          },
          requestId: params.requestId,
        },
        refreshToken: replacement.rawToken,
        refreshCookieMaxAgeMs: Math.max(0, result.newRefreshTokenExpiresAt.getTime() - Date.now()),
      };
    },

    async logout(params: {
      rawRefreshToken: unknown;
      requestId: string;
    }): Promise<GenericAuthSuccessDto> {
      if (isValidRefreshTokenFormat(params.rawRefreshToken)) {
        const tokenHash = hashRefreshToken(params.rawRefreshToken);
        try {
          const outcome = await sessionRepository.revokeSessionByRefreshTokenHash({
            tokenHash,
            reason: 'user_logout',
            correlationId: params.requestId,
          });
          if (outcome.revoked) {
            logger.info(
              {
                requestId: params.requestId,
                userId: outcome.userId,
                sessionId: outcome.sessionId,
                event: 'auth.logout.revoked',
              },
              'Session logged out',
            );
          }
        } catch (err) {
          if (isDatabaseUnavailableError(err)) {
            throw new ServiceUnavailableError('Database service is temporarily unavailable.');
          }
          throw err;
        }
      }

      return {
        success: true,
        message: 'Logged out.',
        requestId: params.requestId,
      };
    },

    async logoutAll(params: { userId: string; requestId: string }): Promise<GenericAuthSuccessDto> {
      const revokedCount = await sessionService.logoutAll({
        userId: params.userId,
        correlationId: params.requestId,
      });

      logger.info(
        {
          requestId: params.requestId,
          userId: params.userId,
          revokedCount,
          event: 'auth.logout_all.completed',
        },
        'All sessions revoked for user',
      );

      return {
        success: true,
        message: 'Logged out from all devices.',
        requestId: params.requestId,
      };
    },

    async getCurrentUser(params: {
      userId: string;
      requestId: string;
    }): Promise<CurrentUserResponseDto> {
      let user;
      try {
        user = await authRepository.findUserById(params.userId);
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }

      if (!user || user.status !== 'ACTIVE') {
        throw new UnauthorizedError();
      }

      return {
        success: true,
        data: {
          user: mapUserToCurrentDto(user),
        },
        requestId: params.requestId,
      };
    },

    async listSessions(params: {
      userId: string;
      currentSessionId: string;
      requestId: string;
    }): Promise<SessionsListResponseDto> {
      const sessions = await sessionService.listActiveSessions(
        params.userId,
        params.currentSessionId,
      );
      return {
        success: true,
        data: { sessions },
        requestId: params.requestId,
      };
    },

    async revokeSession(params: {
      userId: string;
      currentSessionId: string;
      targetSessionId: string;
      requestId: string;
    }): Promise<{ body: GenericAuthSuccessDto; revokedCurrent: boolean }> {
      try {
        await sessionService.revokeSession({
          userId: params.userId,
          sessionId: params.targetSessionId,
          correlationId: params.requestId,
        });
      } catch (err) {
        if (err instanceof NotFoundError) {
          throw err;
        }
        throw err;
      }

      logger.info(
        {
          requestId: params.requestId,
          userId: params.userId,
          targetSessionId: params.targetSessionId,
          event: 'auth.session.revoked',
        },
        'Session revoked',
      );

      return {
        body: {
          success: true,
          message: 'Session revoked.',
          requestId: params.requestId,
        },
        revokedCurrent: params.targetSessionId === params.currentSessionId,
      };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
