import type { NextFunction, Request, Response } from 'express';
import type { HealthService } from './health.service.js';

export function createHealthController(healthService: HealthService) {
  function liveness(_req: Request, res: Response): void {
    res.status(200).json(healthService.getLiveness());
  }

  async function readiness(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await healthService.getReadiness();
      res.status(result.httpStatus).json(result.body);
    } catch (error) {
      next(error);
    }
  }

  return { liveness, readiness };
}
