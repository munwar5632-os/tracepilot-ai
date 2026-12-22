import crypto from 'node:crypto';
import { METRIC_EVENTS_CHANNEL, type MetricRealtimeEvent } from '@tracepilot/monitoring';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { NotFoundError } from '../../lib/errors.js';
import type { PrismaClient } from '../../lib/prisma.js';
import type { AuthenticatedCredential } from '../logs/log.service.js';
import type { LogRepository } from '../logs/log.repository.js';
import { aggregateMetricIntervals, type MetricIntervalLike } from './metrics-math.js';
import type { MetricsRepository } from './metrics.repository.js';
import {
  resolveMetricTimeWindow,
  type MetricsQueryInput,
  type SingleMetricIntervalInput,
} from './metrics.validation.js';

export interface MetricEventPublisher {
  publishIngested: (events: MetricRealtimeEvent[]) => Promise<void>;
}

export function createMetricEventPublisher(
  redis: Redis,
  logger: Logger,
  channel = METRIC_EVENTS_CHANNEL,
): MetricEventPublisher {
  return {
    async publishIngested(events) {
      if (events.length === 0) return;
      try {
        const pipeline = redis.pipeline();
        for (const ev of events) {
          pipeline.publish(channel, JSON.stringify(ev));
        }
        await pipeline.exec();
      } catch (err) {
        logger.warn(
          { err: err instanceof Error ? err.message : String(err), count: events.length },
          'Failed to publish realtime metric events',
        );
      }
    },
  };
}

export interface MetricsServiceDeps {
  prisma: PrismaClient;
  metricsRepository: MetricsRepository;
  logRepository: LogRepository;
  eventPublisher?: MetricEventPublisher;
  retentionDays?: number;
  cleanupBatchSize?: number;
}

function buildTimeSeriesBuckets(
  intervals: Array<MetricIntervalLike & { intervalEnd: Date }>,
  from: Date,
  to: Date,
  bucketSeconds: number,
) {
  const bucketMs = bucketSeconds * 1000;
  const startBucket = Math.floor(from.getTime() / bucketMs) * bucketMs;
  const endBucket = Math.floor(to.getTime() / bucketMs) * bucketMs;
  const buckets = new Map<number, Array<MetricIntervalLike & { intervalEnd: Date }>>();

  for (const row of intervals) {
    const key = Math.floor(row.intervalEnd.getTime() / bucketMs) * bucketMs;
    if (key < startBucket || key > endBucket) continue;
    const list = buckets.get(key);
    if (list) list.push(row);
    else buckets.set(key, [row]);
  }

  const out: Array<{
    timestamp: string;
    hasData: boolean;
    totalRequests: number | null;
    requestsPerSecond: number | null;
    serverErrorRatePercent: number | null;
    clientErrorRatePercent: number | null;
    status1xx: number | null;
    status2xx: number | null;
    status3xx: number | null;
    status4xx: number | null;
    status5xx: number | null;
    averageLatencyMs: number | null;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    p99LatencyMs: number | null;
    avgCpuPercent: number | null;
    avgMemoryRssBytes: number | null;
    avgMemoryHeapUsedBytes: number | null;
    avgMemoryHeapTotalBytes: number | null;
  }> = [];

  for (let ts = startBucket; ts <= endBucket; ts += bucketMs) {
    const rows = buckets.get(ts);
    if (!rows || rows.length === 0) {
      // Preserve missing telemetry explicitly as nulls — never fabricate zeros!
      out.push({
        timestamp: new Date(ts).toISOString(),
        hasData: false,
        totalRequests: null,
        requestsPerSecond: null,
        serverErrorRatePercent: null,
        clientErrorRatePercent: null,
        status1xx: null,
        status2xx: null,
        status3xx: null,
        status4xx: null,
        status5xx: null,
        averageLatencyMs: null,
        p50LatencyMs: null,
        p95LatencyMs: null,
        p99LatencyMs: null,
        avgCpuPercent: null,
        avgMemoryRssBytes: null,
        avgMemoryHeapUsedBytes: null,
        avgMemoryHeapTotalBytes: null,
      });
      continue;
    }

    const agg = aggregateMetricIntervals(rows, bucketSeconds);
    out.push({
      timestamp: new Date(ts).toISOString(),
      hasData: true,
      totalRequests: agg.totalRequests,
      requestsPerSecond: agg.requestsPerSecond,
      serverErrorRatePercent: agg.serverErrorRatePercent,
      clientErrorRatePercent: agg.clientErrorRatePercent,
      status1xx: agg.status1xx,
      status2xx: agg.status2xx,
      status3xx: agg.status3xx,
      status4xx: agg.status4xx,
      status5xx: agg.status5xx,
      averageLatencyMs: agg.averageLatencyMs,
      p50LatencyMs: agg.p50LatencyMs,
      p95LatencyMs: agg.p95LatencyMs,
      p99LatencyMs: agg.p99LatencyMs,
      avgCpuPercent: agg.avgCpuPercent,
      avgMemoryRssBytes: agg.avgMemoryRssBytes,
      avgMemoryHeapUsedBytes: agg.avgMemoryHeapUsedBytes,
      avgMemoryHeapTotalBytes: agg.avgMemoryHeapTotalBytes,
    });
  }

  return out;
}

export function createMetricsService(deps: MetricsServiceDeps) {
  const { prisma, metricsRepository, logRepository, eventPublisher } = deps;

  async function ensureActiveEnvironment(scope: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
  }) {
    const env = await prisma.environment.findFirst({
      where: {
        id: scope.environmentId,
        projectId: scope.projectId,
        workspaceId: scope.workspaceId,
        project: { archivedAt: null },
        workspace: { archivedAt: null },
      },
      select: { id: true },
    });
    if (!env) throw new NotFoundError('Environment not found');
  }

  return {
    async ingestIntervals(
      credential: AuthenticatedCredential,
      intervals: SingleMetricIntervalInput[],
    ) {
      const rows = intervals.map((item) => {
        const start = new Date(item.intervalStart);
        const end = new Date(item.intervalEnd);
        const intervalSeconds = (end.getTime() - start.getTime()) / 1000;
        return {
          workspaceId: credential.workspaceId,
          projectId: credential.projectId,
          environmentId: credential.environmentId,
          serviceId: credential.serviceId,
          instanceId: item.instanceId,
          eventId: item.eventId,
          intervalStart: start,
          intervalEnd: end,
          intervalSeconds,
          totalRequests: item.totalRequests,
          successfulRequests: item.successfulRequests,
          failedRequests: item.failedRequests,
          status1xx: item.status1xx,
          status2xx: item.status2xx,
          status3xx: item.status3xx,
          status4xx: item.status4xx,
          status5xx: item.status5xx,
          durationSumMs: item.durationSumMs,
          durationCount: item.durationCount,
          durationMinMs: item.durationMinMs ?? null,
          durationMaxMs: item.durationMaxMs ?? null,
          histogramBoundsMs: item.histogramBoundsMs,
          histogramCounts: item.histogramCounts,
          cpuPercent: item.cpuPercent ?? null,
          cpuCoreCount: item.cpuCoreCount ?? null,
          memoryRssBytes:
            item.memoryRssBytes === null || item.memoryRssBytes === undefined
              ? null
              : BigInt(item.memoryRssBytes),
          memoryHeapUsedBytes:
            item.memoryHeapUsedBytes === null || item.memoryHeapUsedBytes === undefined
              ? null
              : BigInt(item.memoryHeapUsedBytes),
          memoryHeapTotalBytes:
            item.memoryHeapTotalBytes === null || item.memoryHeapTotalBytes === undefined
              ? null
              : BigInt(item.memoryHeapTotalBytes),
          processUptimeSeconds: item.processUptimeSeconds ?? null,
        };
      });

      const { inserted, duplicates } = await metricsRepository.insertIntervalsIdempotent(rows);
      await logRepository.touchCredentialLastUsed(credential.id).catch(() => undefined);

      // Publish lightweight invalidation notification ONLY after PostgreSQL commit.
      if (eventPublisher && inserted.length > 0) {
        const events: MetricRealtimeEvent[] = inserted.map((rec) => ({
          eventId: crypto.randomUUID(),
          type: 'metric.interval.ingested',
          occurredAt: new Date().toISOString(),
          workspaceId: rec.workspaceId,
          projectId: rec.projectId,
          environmentId: rec.environmentId,
          serviceId: rec.serviceId,
          instanceId: rec.instanceId,
          intervalEnd: rec.intervalEnd.toISOString(),
        }));
        await eventPublisher.publishIngested(events);
      }

      return {
        accepted: inserted.length,
        duplicates,
        total: intervals.length,
      };
    },

    async getOverview(
      scope: { workspaceId: string; projectId: string; environmentId: string },
      query: MetricsQueryInput,
    ) {
      await ensureActiveEnvironment(scope);
      const { from, to, bucketSeconds } = resolveMetricTimeWindow(
        query.range,
        query.from,
        query.to,
      );
      const [intervals, services, instances] = await Promise.all([
        metricsRepository.findIntervals({
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          from,
          to,
          serviceId: query.serviceId,
          instanceId: query.instanceId,
        }),
        metricsRepository.listServicesInEnvironment(scope),
        metricsRepository.listReportingInstances({
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          serviceId: query.serviceId,
          from,
        }),
      ]);

      const summary = aggregateMetricIntervals(intervals);
      const series = buildTimeSeriesBuckets(intervals, from, to, bucketSeconds);

      // Per-service comparison table
      const byService = new Map<string, typeof intervals>();
      for (const row of intervals) {
        const arr = byService.get(row.serviceId);
        if (arr) arr.push(row);
        else byService.set(row.serviceId, [row]);
      }

      const comparison = services.map((svc) => {
        const rows = byService.get(svc.id) ?? [];
        const agg = aggregateMetricIntervals(rows);
        const lastRow = rows[rows.length - 1];
        return {
          serviceId: svc.id,
          serviceName: svc.name,
          serviceSlug: svc.slug,
          monitoringStatus: svc.currentStatus,
          hasMetrics: rows.length > 0,
          intervalCount: agg.intervalCount,
          totalRequests: agg.totalRequests,
          requestsPerSecond: agg.requestsPerSecond,
          averageLatencyMs: agg.averageLatencyMs,
          p95LatencyMs: agg.p95LatencyMs,
          p99LatencyMs: agg.p99LatencyMs,
          serverErrorRatePercent: agg.serverErrorRatePercent,
          clientErrorRatePercent: agg.clientErrorRatePercent,
          avgCpuPercent: agg.avgCpuPercent,
          avgMemoryRssBytes: agg.avgMemoryRssBytes,
          lastReportedAt: lastRow ? lastRow.intervalEnd.toISOString() : null,
        };
      });

      return {
        window: { from: from.toISOString(), to: to.toISOString(), bucketSeconds },
        summary,
        series,
        comparison,
        instances,
      };
    },

    async getServiceMetrics(
      scope: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
      },
      query: MetricsQueryInput,
    ) {
      await ensureActiveEnvironment(scope);
      const svc = await prisma.monitoredService.findFirst({
        where: {
          id: scope.serviceId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          archivedAt: null,
        },
        select: { id: true, name: true, slug: true },
      });
      if (!svc) throw new NotFoundError('Monitored service not found');

      const { from, to, bucketSeconds } = resolveMetricTimeWindow(
        query.range,
        query.from,
        query.to,
      );
      const [intervals, instances] = await Promise.all([
        metricsRepository.findIntervals({
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          serviceId: scope.serviceId,
          from,
          to,
          instanceId: query.instanceId,
        }),
        metricsRepository.listReportingInstances({
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          serviceId: scope.serviceId,
          from,
        }),
      ]);

      return {
        service: svc,
        window: { from: from.toISOString(), to: to.toISOString(), bucketSeconds },
        summary: aggregateMetricIntervals(intervals),
        series: buildTimeSeriesBuckets(intervals, from, to, bucketSeconds),
        instances,
      };
    },

    async runRetentionCleanup(now = new Date()) {
      const retentionDays = deps.retentionDays ?? 7;
      const batchSize = deps.cleanupBatchSize ?? 500;
      const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
      let deletedCount = 0;
      let batches = 0;
      for (let i = 0; i < 20; i++) {
        const deleted = await metricsRepository.deleteExpiredIntervalsBatch(cutoff, batchSize);
        batches += 1;
        deletedCount += deleted;
        if (deleted < batchSize) break;
      }
      return { deletedCount, batches, cutoffIso: cutoff.toISOString(), retentionDays };
    },
  };
}

export type MetricsService = ReturnType<typeof createMetricsService>;
