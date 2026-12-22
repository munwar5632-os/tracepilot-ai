import type { NextFunction, Request, Response } from 'express';
import { ServiceUnavailableError, UnauthorizedError } from '../lib/errors.js';
import type { JwtService } from '../lib/jwt.js';
import { isDatabaseUnavailableError } from '../lib/prisma-errors.js';
import type { SessionRepository } from '../modules/sessions/session.repository.js';

export interface AuthenticateOptions {
  jwtService: JwtService;
  sessionRepository: SessionRepository;
}

function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) return null;
  const parts = authorizationHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') return null;
  const token = parts[1]?.trim();
  if (!token || token.length < 16) return null;
  return token;
}

/**
 * Validates Authorization Bearer JWT and verifies live PostgreSQL session + user state.
 * Never accepts tokens via URL query parameters.
 */
export function createAuthenticateMiddleware(options: AuthenticateOptions) {
  const { jwtService, sessionRepository } = options;

  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      next(new UnauthorizedError());
      return;
    }

    let claims;
    try {
      claims = await jwtService.verifyAccessToken(token);
    } catch {
      next(new UnauthorizedError());
      return;
    }

    let sessionRecord;
    try {
      sessionRecord = await sessionRepository.findSessionWithUser(claims.sid);
    } catch (err) {
      if (isDatabaseUnavailableError(err)) {
        next(new ServiceUnavailableError('Database service is temporarily unavailable.'));
        return;
      }
      next(err);
      return;
    }

    const now = new Date();
    if (
      !sessionRecord ||
      sessionRecord.userId !== claims.sub ||
      sessionRecord.revokedAt !== null ||
      sessionRecord.expiresAt <= now ||
      sessionRecord.user.status !== 'ACTIVE'
    ) {
      next(new UnauthorizedError());
      return;
    }

    req.auth = {
      userId: sessionRecord.user.id,
      sessionId: sessionRecord.id,
      tokenJti: claims.jti,
      emailVerified: sessionRecord.user.emailVerifiedAt !== null,
    };

    next();
  };
}

export { requireVerifiedEmail } from './require-verified-email.js';
