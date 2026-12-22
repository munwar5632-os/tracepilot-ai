import type { PrismaClient } from '../../lib/prisma.js';

export interface InsertMetricIntervalInput {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  instanceId: string;
  eventId: string;
  intervalStart: Date;
  intervalEnd: Date;
  intervalSeconds: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  status1xx: number;
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  durationSumMs: number;
  durationCount: number;
  durationMinMs: number | null;
  durationMaxMs: number | null;
  histogramBoundsMs: number[];
  histogramCounts: number[];
  cpuPercent: number | null;
  cpuCoreCount: number | null;
  memoryRssBytes: bigint | null;
  memoryHeapUsedBytes: bigint | null;
  memoryHeapTotalBytes: bigint | null;
  processUptimeSeconds: number | null;
}

export interface MetricFilterParams {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  from: Date;
  to: Date;
  serviceId?: string;
  instanceId?: string;
}

export function createMetricsRepository(prisma: PrismaClient) {
  return {
    async insertIntervalsIdempotent(rows: InsertMetricIntervalInput[]) {
      const inserted: Array<{
        id: string;
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
        instanceId: string;
        intervalEnd: Date;
      }> = [];
      let duplicates = 0;

      for (const row of rows) {
        const res = await prisma.$queryRaw<
          Array<{
            id: string;
            workspace_id: string;
            project_id: string;
            environment_id: string;
            service_id: string;
            instance_id: string;
            interval_end: Date;
          }>
        >`
          INSERT INTO "service_metric_intervals" (
            "workspace_id", "project_id", "environment_id", "service_id",
            "instance_id", "event_id", "interval_start", "interval_end", "interval_seconds",
            "total_requests", "successful_requests", "failed_requests",
            "status_1xx", "status_2xx", "status_3xx", "status_4xx", "status_5xx",
            "duration_sum_ms", "duration_count", "duration_min_ms", "duration_max_ms",
            "histogram_bounds_ms", "histogram_counts",
            "cpu_percent", "cpu_core_count",
            "memory_rss_bytes", "memory_heap_used_bytes", "memory_heap_total_bytes",
            "process_uptime_seconds"
          ) VALUES (
            ${row.workspaceId}::uuid, ${row.projectId}::uuid, ${row.environmentId}::uuid, ${row.serviceId}::uuid,
            ${row.instanceId}, ${row.eventId}, ${row.intervalStart}, ${row.intervalEnd}, ${row.intervalSeconds},
            ${row.totalRequests}, ${row.successfulRequests}, ${row.failedRequests},
            ${row.status1xx}, ${row.status2xx}, ${row.status3xx}, ${row.status4xx}, ${row.status5xx},
            ${row.durationSumMs}, ${row.durationCount}, ${row.durationMinMs}, ${row.durationMaxMs},
            ${row.histogramBoundsMs}::double precision[], ${row.histogramCounts}::integer[],
            ${row.cpuPercent}, ${row.cpuCoreCount},
            ${row.memoryRssBytes}, ${row.memoryHeapUsedBytes}, ${row.memoryHeapTotalBytes},
            ${row.processUptimeSeconds}
          )
          ON CONFLICT ("service_id", "event_id") DO NOTHING
          RETURNING "id", "workspace_id", "project_id", "environment_id", "service_id", "instance_id", "interval_end"
        `;
        const rec = res[0];
        if (!rec) {
          duplicates += 1;
        } else {
          inserted.push({
            id: rec.id,
            workspaceId: rec.workspace_id,
            projectId: rec.project_id,
            environmentId: rec.environment_id,
            serviceId: rec.service_id,
            instanceId: rec.instance_id,
            intervalEnd: rec.interval_end,
          });
        }
      }

      return { inserted, duplicates };
    },

    async findIntervals(filters: MetricFilterParams) {
      return prisma.serviceMetricInterval.findMany({
        where: {
          workspaceId: filters.workspaceId,
          projectId: filters.projectId,
          environmentId: filters.environmentId,
          intervalEnd: {
            gte: filters.from,
            lte: filters.to,
          },
          ...(filters.serviceId ? { serviceId: filters.serviceId } : {}),
          ...(filters.instanceId ? { instanceId: filters.instanceId } : {}),
        },
        orderBy: [{ intervalEnd: 'asc' }],
        take: 10_000,
      });
    },

    async listServicesInEnvironment(scope: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
    }) {
      return prisma.monitoredService.findMany({
        where: {
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          archivedAt: null,
        },
        orderBy: [{ name: 'asc' }],
        select: {
          id: true,
          name: true,
          slug: true,
          currentStatus: true,
        },
      });
    },

    async listReportingInstances(scope: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId?: string;
      from: Date;
    }) {
      const rows = await prisma.serviceMetricInterval.groupBy({
        by: ['serviceId', 'instanceId'],
        where: {
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          intervalEnd: { gte: scope.from },
          ...(scope.serviceId ? { serviceId: scope.serviceId } : {}),
        },
        _max: { intervalEnd: true },
        _count: { _all: true },
      });
      return rows.map((r) => ({
        serviceId: r.serviceId,
        instanceId: r.instanceId,
        intervalCount: r._count._all,
        lastReportedAt: r._max.intervalEnd?.toISOString() ?? null,
      }));
    },

    async deleteExpiredIntervalsBatch(cutoff: Date, batchSize: number): Promise<number> {
      const deleted = await prisma.$executeRaw`
        WITH victim AS (
          SELECT "id"
          FROM "service_metric_intervals"
          WHERE "ingested_at" < ${cutoff}::timestamptz
          ORDER BY "ingested_at" ASC
          LIMIT ${batchSize}
        )
        DELETE FROM "service_metric_intervals" s
        USING victim v
        WHERE s."id" = v."id"
      `;
      return Number(deleted);
    },
  };
}

export type MetricsRepository = ReturnType<typeof createMetricsRepository>;
