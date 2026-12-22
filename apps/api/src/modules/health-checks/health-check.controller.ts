import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { HealthCheckService } from './health-check.service.js';
import type {
  CheckNowBody,
  ListHealthChecksQuery,
  StatisticsQuery,
  TimeSeriesQuery,
} from './health-check.validation.js';

export function createHealthCheckController(healthCheckService: HealthCheckService) {
  return {
    async checkNow(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const body = req.body as CheckNowBody;
        const result = await healthCheckService.executeManualCheck({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          serviceId: req.params.serviceId!,
          executionId: body?.executionId,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async listChecks(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await healthCheckService.listChecks({
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          serviceId: req.params.serviceId!,
          query: req.query as unknown as ListHealthChecksQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getHealthSummary(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await healthCheckService.getHealthSummary({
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

    async getStatistics(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await healthCheckService.getStatistics({
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          serviceId: req.params.serviceId!,
          query: req.query as unknown as StatisticsQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getTimeSeries(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await healthCheckService.getTimeSeries({
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          serviceId: req.params.serviceId!,
          query: req.query as unknown as TimeSeriesQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getLatestCheck(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await healthCheckService.getLatestCheck({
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

    async getEnvironmentOverview(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await healthCheckService.getEnvironmentOverview({
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          query: req.query as unknown as StatisticsQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async getEnvironmentTimeSeries(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await healthCheckService.getEnvironmentTimeSeries({
          workspaceId: req.params.workspaceId!,
          projectId: req.params.projectId!,
          environmentId: req.params.environmentId!,
          query: req.query as unknown as TimeSeriesQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
