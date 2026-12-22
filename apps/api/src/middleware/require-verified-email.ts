import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';

/**
 * Enforces verified email ownership before allowing workspace/business operations.
 * Returns HTTP 403 without leaking internal account state.
 */
export function requireVerifiedEmail(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(new UnauthorizedError());
    return;
  }
  if (!req.auth.emailVerified) {
    next(new ForbiddenError('Email verification is required for this action.'));
    return;
  }
  next();
}
