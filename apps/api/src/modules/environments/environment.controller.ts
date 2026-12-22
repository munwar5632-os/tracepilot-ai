import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { EnvironmentService } from './environment.service.js';
import type {
  CreateEnvironmentBody,
  ListEnvironmentsQuery,
  UpdateEnvironmentBody,
} from './environment.validation.js';

export function createEnvironmentController(environmentService: EnvironmentService) {
  return {
    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await environmentService.listEnvironments({
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          query: req.query as unknown as ListEnvironmentsQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await environmentService.getEnvironment({
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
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
        const body = req.body as CreateEnvironmentBody;
        const result = await environmentService.createEnvironment({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          name: body.name,
          slug: body.slug,
          type: body.type,
          requestId: req.requestId,
        });
        res.status(201).json(result);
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
        const body = req.body as UpdateEnvironmentBody;
        const result = await environmentService.updateEnvironment({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          name: body.name,
          type: body.type,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const result = await environmentService.deleteEnvironment({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
