import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { AuthorizationService } from '../authorization/authorization.service.js';
import { ServiceUnavailableError, UnauthorizedError, ValidationError } from '../lib/errors.js';
import { isDatabaseUnavailableError } from '../lib/prisma-errors.js';

const workspaceIdParamSchema = z.string().uuid('Workspace ID must be a valid UUID.');

/**
 * Resolves live PostgreSQL workspace membership for `:workspaceId` on every request.
 * Never trusts roles from JWTs, headers, query params, or request bodies.
 */
export function createRequireWorkspaceAccess(authorizationService: AuthorizationService) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }

    const parsed = workspaceIdParamSchema.safeParse(req.params.workspaceId);
    if (!parsed.success) {
      next(
        new ValidationError('Invalid workspace identifier.', [
          { field: 'workspaceId', message: 'Workspace ID must be a valid UUID.' },
        ]),
      );
      return;
    }

    try {
      const access = await authorizationService.resolveWorkspaceAccess(
        req.auth.userId,
        parsed.data,
      );
      req.workspaceAccess = access;
      next();
    } catch (err) {
      if (isDatabaseUnavailableError(err)) {
        next(new ServiceUnavailableError('Database service is temporarily unavailable.'));
        return;
      }
      next(err);
    }
  };
}
