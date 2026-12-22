import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { ServiceService } from './service.service.js';
import type {
  CreateServiceBody,
  ListServicesQuery,
  UpdateServiceBody,
} from './service.validation.js';

export function createServiceController(serviceService: ServiceService) {
  return {
    getApprovedTargets(req: Request, res: Response): void {
      res.status(200).json(serviceService.getApprovedTargets(req.requestId));
    },

    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await serviceService.listServices({
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          query: req.query as unknown as ListServicesQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await serviceService.getService({
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          serviceId: req.params.serviceId!,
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
        const result = await serviceService.createService({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          input: req.body as CreateServiceBody,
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
        const result = await serviceService.updateService({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          serviceId: req.params.serviceId!,
          input: req.body as UpdateServiceBody,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async pause(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const result = await serviceService.pauseService({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          serviceId: req.params.serviceId!,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async resume(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const result = await serviceService.resumeService({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          serviceId: req.params.serviceId!,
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
        const result = await serviceService.archiveService({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          serviceId: req.params.serviceId!,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
