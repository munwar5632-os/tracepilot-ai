import { Router } from 'express';
import { createHealthController } from './health.controller.js';
import type { HealthService } from './health.service.js';

export function createHealthRouter(healthService: HealthService): Router {
  const router = Router();
  const controller = createHealthController(healthService);

  router.get('/healthz', controller.liveness);
  router.get('/readyz', controller.readiness);

  return router;
}
