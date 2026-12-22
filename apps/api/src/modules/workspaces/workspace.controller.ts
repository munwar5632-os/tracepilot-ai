import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { WorkspaceService } from './workspace.service.js';
import type {
  CreateWorkspaceBody,
  ListWorkspacesQuery,
  UpdateWorkspaceBody,
} from './workspace.validation.js';

export function createWorkspaceController(workspaceService: WorkspaceService) {
  return {
    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const result = await workspaceService.listForUser({
          userId: req.auth.userId,
          query: req.query as unknown as ListWorkspacesQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async create(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const body = req.body as CreateWorkspaceBody;
        const result = await workspaceService.createWorkspace({
          userId: req.auth.userId,
          name: body.name,
          requestId: req.requestId,
        });
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const result = await workspaceService.getWorkspace({
          userId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async update(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const body = req.body as UpdateWorkspaceBody;
        const result = await workspaceService.updateWorkspace({
          userId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          name: body.name,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async archive(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const result = await workspaceService.archiveWorkspace({
          userId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
