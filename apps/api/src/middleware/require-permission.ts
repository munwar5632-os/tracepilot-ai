import type { NextFunction, Request, Response } from 'express';
import type { Permission } from '../authorization/permissions.js';
import { hasPermission } from '../authorization/role-permissions.js';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../lib/errors.js';

/**
 * Deny-by-default RBAC guard. Must run after `authenticate` and `requireWorkspaceAccess`.
 */
export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }
    if (!req.workspaceAccess) {
      next(new NotFoundError('Workspace not found.'));
      return;
    }
    if (!hasPermission(req.workspaceAccess.role, permission)) {
      next(new ForbiddenError('You do not have permission to perform this action.'));
      return;
    }
    next();
  };
}
