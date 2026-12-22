import express, { Router, type RequestHandler } from 'express';
import { validateBody } from '../../middleware/validate-request.js';
import { createMetricsController } from '../metrics/metrics.controller.js';
import type { MetricsService } from '../metrics/metrics.service.js';
import { createMetricsIngestBodySchema } from '../metrics/metrics.validation.js';
import { createLogController } from './log.controller.js';
import type { AuthenticatedCredential, LogService } from './log.service.js';
import { createIngestBodySchema } from './log.validation.js';

export interface CreateIngestRouterOptions {
  logService: LogService;
  metricsService?: MetricsService;
  maxBatchSize: number;
  bodyLimit: string;
  ipRateLimiter?: RequestHandler;
  credentialRateLimiter?: (keyId: string) => Promise<{ allowed: boolean; retryAfterSec: number }>;
}

const noop: RequestHandler = (_req, _res, next) => next();

function extractIngestionKey(
  headers: Record<string, string | string[] | undefined>,
): string | undefined {
  const xKey = headers['x-tracepilot-key'] ?? headers['x-api-key'];
  if (typeof xKey === 'string' && xKey.trim().length > 0) {
    return xKey.trim();
  }
  const authHeader = headers.authorization;
  if (typeof authHeader === 'string') {
    const match = /^(?:ApiKey|Bearer)\s+(\S+)$/i.exec(authHeader.trim());
    if (match?.[1]) return match[1].trim();
  }
  return undefined;
}

export function createIngestRouter(options: CreateIngestRouterOptions): Router {
  const router = Router();
  const controller = createLogController(options.logService);
  const bodySchema = createIngestBodySchema(options.maxBatchSize);

  function makeAuthenticateCredential(
    requiredScope: 'logs:write' | 'metrics:write',
  ): RequestHandler {
    return async (req, res, next) => {
      try {
        const rawKey = extractIngestionKey(req.headers);
        const cred: AuthenticatedCredential = await options.logService.authenticateCredential(
          rawKey,
          requiredScope,
        );
        if (options.credentialRateLimiter) {
          const result = await options.credentialRateLimiter(cred.keyId);
          if (!result.allowed) {
            res.setHeader('Retry-After', String(result.retryAfterSec));
            res.status(429).json({
              success: false,
              error: {
                code: 'RATE_LIMITED',
                message: 'Ingestion credential rate limit exceeded',
              },
            });
            return;
          }
        }
        res.locals.ingestionCredential = cred;
        next();
      } catch (err) {
        next(err);
      }
    };
  }

  router.post(
    '/logs',
    options.ipRateLimiter ?? noop,
    express.json({ limit: options.bodyLimit }),
    makeAuthenticateCredential('logs:write'),
    validateBody(bodySchema),
    controller.ingest,
  );

  if (options.metricsService) {
    const metricsController = createMetricsController(options.metricsService);
    const metricsBodySchema = createMetricsIngestBodySchema(options.maxBatchSize);
    router.post(
      '/metrics',
      options.ipRateLimiter ?? noop,
      express.json({ limit: options.bodyLimit }),
      makeAuthenticateCredential('metrics:write'),
      validateBody(metricsBodySchema),
      metricsController.ingest,
    );
  }

  return router;
}
