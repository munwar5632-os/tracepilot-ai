import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { ProjectService } from './project.service.js';
import type {
  CreateProjectBody,
  ListProjectsQuery,
  UpdateProjectBody,
} from './project.validation.js';

export function createProjectController(projectService: ProjectService) {
  return {
    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await projectService.listProjects({
          workspaceId: req.params.workspaceId!,
          query: req.query as unknown as ListProjectsQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await projectService.getProject({
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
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
        const body = req.body as CreateProjectBody;
        const result = await projectService.createProject({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          name: body.name,
          slug: body.slug,
          description: body.description,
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
        const body = req.body as UpdateProjectBody;
        const result = await projectService.updateProject({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          name: body.name,
          description: body.description,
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
        const result = await projectService.archiveProject({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
