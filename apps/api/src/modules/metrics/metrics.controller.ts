import type { RequestHandler } from 'express';
import type { AuthenticatedCredential } from '../logs/log.service.js';
import type { MetricsService } from './metrics.service.js';
import type { MetricsQueryInput, SingleMetricIntervalInput } from './metrics.validation.js';

export function createMetricsController(metricsService: MetricsService) {
  const ingest: RequestHandler = async (req, res, next) => {
    try {
      const credential = res.locals.ingestionCredential as AuthenticatedCredential;
      const body = req.body as
        { intervals?: SingleMetricIntervalInput[] } | SingleMetricIntervalInput;
      const intervals =
        'intervals' in body && Array.isArray(body.intervals)
          ? body.intervals
          : [body as SingleMetricIntervalInput];
      const result = await metricsService.ingestIntervals(credential, intervals);
      res.status(202).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  const getOverview: RequestHandler = async (req, res, next) => {
    try {
      const { workspaceId, projectId, environmentId } = req.params as Record<string, string>;
      const query = req.query as unknown as MetricsQueryInput;
      const data = await metricsService.getOverview(
        {
          workspaceId: workspaceId!,
          projectId: projectId!,
          environmentId: environmentId!,
        },
        query,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  const getServiceMetrics: RequestHandler = async (req, res, next) => {
    try {
      const { workspaceId, projectId, environmentId, serviceId } = req.params as Record<
        string,
        string
      >;
      const query = req.query as unknown as MetricsQueryInput;
      const data = await metricsService.getServiceMetrics(
        {
          workspaceId: workspaceId!,
          projectId: projectId!,
          environmentId: environmentId!,
          serviceId: serviceId!,
        },
        query,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  return {
    ingest,
    getOverview,
    getServiceMetrics,
  };
}

export type MetricsController = ReturnType<typeof createMetricsController>;
