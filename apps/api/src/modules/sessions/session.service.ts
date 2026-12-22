import { NotFoundError, ServiceUnavailableError } from '../../lib/errors.js';
import { isDatabaseUnavailableError } from '../../lib/prisma-errors.js';
import { mapSessionToSummaryDto } from './session.mapper.js';
import type { SessionRepository } from './session.repository.js';
import type { SessionSummaryDto } from './session.types.js';

export function createSessionService(sessionRepository: SessionRepository) {
  return {
    async listActiveSessions(
      userId: string,
      currentSessionId: string,
    ): Promise<SessionSummaryDto[]> {
      try {
        const sessions = await sessionRepository.findActiveSessionsForUser(userId, new Date());
        return sessions.map((s) => mapSessionToSummaryDto(s, currentSessionId));
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }
    },

    async revokeSession(params: {
      userId: string;
      sessionId: string;
      correlationId: string;
    }): Promise<void> {
      let revoked: boolean;
      try {
        revoked = await sessionRepository.revokeSessionForUser({
          userId: params.userId,
          sessionId: params.sessionId,
          reason: 'user_revoked',
          correlationId: params.correlationId,
        });
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }

      if (!revoked) {
        // Consistent 404 prevents leaking existence of another user's session.
        throw new NotFoundError('Session not found.');
      }
    },

    async logoutAll(params: { userId: string; correlationId: string }): Promise<number> {
      try {
        return await sessionRepository.revokeAllSessionsForUser({
          userId: params.userId,
          reason: 'logout_all',
          correlationId: params.correlationId,
        });
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }
    },
  };
}

export type SessionService = ReturnType<typeof createSessionService>;
