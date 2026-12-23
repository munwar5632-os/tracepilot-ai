import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type Router } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import type { ApiEnv } from './config/env.js';
import { prometheusMetricsMiddleware, renderPrometheusMetrics } from './core/metrics.js';
import { createErrorHandler } from './middleware/error-handler.js';
import { notFoundMiddleware } from './middleware/not-found.js';
import { requestIdMiddleware } from './middleware/request-id.js';
import { createRequestLogger } from './middleware/request-logger.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createHealthService, type HealthCheckProviders } from './modules/health/health.service.js';

export interface CreateAppOptions {
  env: Pick<ApiEnv, 'NODE_ENV' | 'corsOriginsList' | 'REQUEST_BODY_LIMIT'>;
  logger: Logger;
  healthProviders: HealthCheckProviders;
  authRouter?: Router;
  workspaceRouter?: Router;
  ingestRouter?: Router;
  mcpRouter?: Router;
  notificationRouter?: Router;
  csrfHeaderName?: string;
}

export function createApp(options: CreateAppOptions): Express {
  const {
    env,
    logger,
    healthProviders,
    authRouter,
    workspaceRouter,
    ingestRouter,
    mcpRouter,
    notificationRouter,
    csrfHeaderName = 'x-tracepilot-csrf',
  } = options;
  const app = express();

  app.disable('x-powered-by');
  app.use(requestIdMiddleware);
  app.use(prometheusMetricsMiddleware);
  app.use(createRequestLogger(logger));
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.corsOriginsList.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Request-Id',
        'X-API-Key',
        'X-TracePilot-Key',
        csrfHeaderName,
      ],
      exposedHeaders: ['X-Request-Id', 'Retry-After'],
    }),
  );
  app.use(cookieParser());

  // Mount machine ingestion router before global body parser so it enforces its own size limit.
  if (ingestRouter) {
    app.use('/api/v1/ingest', ingestRouter);
  }

  app.use(express.json({ limit: env.REQUEST_BODY_LIMIT }));

  const healthService = createHealthService(env.NODE_ENV, healthProviders);
  const healthRouter = createHealthRouter(healthService);

  // Exposed at root (Phase 1 probes) and under /api/v1 (versioned API contract)
  app.use('/', healthRouter);
  app.use('/api/v1', healthRouter);

  app.get('/metrics', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.status(200).send(renderPrometheusMetrics());
  });

  if (authRouter) {
    app.use('/api/v1/auth', authRouter);
  }

  if (workspaceRouter) {
    app.use('/api/v1/workspaces', workspaceRouter);
  }

  if (mcpRouter) {
    app.use('/api/v1/internal/mcp', mcpRouter);
  }

  if (notificationRouter) {
    app.use('/api/v1/notifications', notificationRouter);
  }

  app.use(notFoundMiddleware);
  app.use(createErrorHandler(logger));

  return app;
}
