import type {
  CheckFailureCategory,
  CheckOutcome,
  CheckTriggerType,
  Prisma,
} from '../../generated/prisma/client.js';
import type { DbClient } from '../users/user.repository.js';

export interface CreateHealthCheckData {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  configurationVersion: number;
  executionId: string;
  triggerType: CheckTriggerType;
  scheduledAt: Date | null;
  startedAt: Date;
  completedAt: Date;
  latencyMs: number;
  httpStatusCode: number | null;
  outcome: CheckOutcome;
  failureCategory: CheckFailureCategory | null;
  safeErrorMessage: string | null;
}

export interface ListHealthChecksOptions {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  limit: number;
  cursor?: { timestamp: Date; id: string };
  from?: Date;
  to?: Date;
  outcome?: CheckOutcome;
  failureCategory?: CheckFailureCategory;
  triggerType?: CheckTriggerType;
}

const EXCLUDED_CATEGORIES: CheckFailureCategory[] = ['INTERNAL_ERROR', 'TARGET_DISALLOWED'];

export function createHealthCheckRepository() {
  return {
    async create(db: DbClient, data: CreateHealthCheckData) {
      return db.healthCheck.create({ data });
    },

    async findByExecutionId(db: DbClient, executionId: string) {
      return db.healthCheck.findUnique({ where: { executionId } });
    },

    async listByService(db: DbClient, options: ListHealthChecksOptions) {
      const where: Prisma.HealthCheckWhereInput = {
        workspaceId: options.workspaceId,
        projectId: options.projectId,
        environmentId: options.environmentId,
        serviceId: options.serviceId,
        ...(options.outcome ? { outcome: options.outcome } : {}),
        ...(options.failureCategory ? { failureCategory: options.failureCategory } : {}),
        ...(options.triggerType ? { triggerType: options.triggerType } : {}),
      };

      const andClauses: Prisma.HealthCheckWhereInput[] = [];
      if (options.from || options.to) {
        andClauses.push({
          startedAt: {
            ...(options.from ? { gte: options.from } : {}),
            ...(options.to ? { lte: options.to } : {}),
          },
        });
      }
      if (options.cursor) {
        andClauses.push({
          OR: [
            { startedAt: { lt: options.cursor.timestamp } },
            {
              AND: [{ startedAt: options.cursor.timestamp }, { id: { lt: options.cursor.id } }],
            },
          ],
        });
      }
      if (andClauses.length > 0) {
        where.AND = andClauses;
      }

      return db.healthCheck.findMany({
        where,
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: options.limit + 1,
      });
    },

    async summarizeByService(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
      },
    ) {
      const baseWhere: Prisma.HealthCheckWhereInput = {
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        environmentId: params.environmentId,
        serviceId: params.serviceId,
        OR: [{ failureCategory: null }, { failureCategory: { notIn: EXCLUDED_CATEGORIES } }],
      };

      const rows = await db.healthCheck.groupBy({
        by: ['triggerType', 'outcome'],
        where: baseWhere,
        _count: { _all: true },
        _sum: { latencyMs: true },
      });

      return rows;
    },

    async findLatestByService(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
      },
    ) {
      return db.healthCheck.findFirst({
        where: {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
        },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      });
    },

    /**
     * Parameterized PostgreSQL aggregation for scheduled checks only,
     * excluding internal infrastructure & policy-disallowed rows.
     */
    async getScheduledStatistics(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
        from: Date;
        to: Date;
      },
    ) {
      const rows = await db.$queryRaw<
        Array<{
          total_checks: bigint;
          successful_checks: bigint;
          failed_checks: bigint;
          avg_latency: number | null;
          min_latency: number | null;
          max_latency: number | null;
          p50_latency: number | null;
          p95_latency: number | null;
          p99_latency: number | null;
        }>
      >`
        SELECT
          COUNT(*)::bigint AS total_checks,
          COUNT(*) FILTER (WHERE outcome = 'SUCCESS')::bigint AS successful_checks,
          COUNT(*) FILTER (WHERE outcome = 'FAILURE')::bigint AS failed_checks,
          AVG(latency_ms)::float8 AS avg_latency,
          MIN(latency_ms)::int AS min_latency,
          MAX(latency_ms)::int AS max_latency,
          PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY latency_ms)::float8 AS p50_latency,
          PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms)::float8 AS p95_latency,
          PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY latency_ms)::float8 AS p99_latency
        FROM health_checks
        WHERE workspace_id = ${params.workspaceId}::uuid
          AND project_id = ${params.projectId}::uuid
          AND environment_id = ${params.environmentId}::uuid
          AND service_id = ${params.serviceId}::uuid
          AND trigger_type = 'SCHEDULED'
          AND started_at >= ${params.from}
          AND started_at <= ${params.to}
          AND (failure_category IS NULL OR failure_category NOT IN ('INTERNAL_ERROR', 'TARGET_DISALLOWED'))
      `;

      const row = rows[0];
      return {
        totalCompletedChecks: Number(row?.total_checks ?? 0n),
        successfulChecks: Number(row?.successful_checks ?? 0n),
        failedChecks: Number(row?.failed_checks ?? 0n),
        averageLatencyMs: row?.avg_latency != null ? Math.round(row.avg_latency) : null,
        minLatencyMs: row?.min_latency ?? null,
        maxLatencyMs: row?.max_latency ?? null,
        p50LatencyMs: row?.p50_latency != null ? Math.round(row.p50_latency) : null,
        p95LatencyMs: row?.p95_latency != null ? Math.round(row.p95_latency) : null,
        p99LatencyMs: row?.p99_latency != null ? Math.round(row.p99_latency) : null,
      };
    },

    /**
     * Parameterized PostgreSQL gap-free time-series bucketing via date_bin + generate_series.
     * Represents missing observations explicitly as NULL — never fabricates zero latency.
     */
    async getScheduledTimeSeries(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
        from: Date;
        to: Date;
        bucketSeconds: number;
      },
    ) {
      const originEpoch = Math.floor(params.from.getTime() / 1000);
      const bucketSec = Math.floor(params.bucketSeconds);
      const rows = await db.$queryRaw<
        Array<{
          bucket_ts: Date;
          successful_checks: bigint;
          failed_checks: bigint;
          total_checks: bigint;
          avg_latency: number | null;
          p95_latency: number | null;
        }>
      >`
        WITH series AS (
          SELECT generate_series(
            date_bin(make_interval(secs => ${bucketSec}), ${params.from}::timestamptz, to_timestamp(${originEpoch})),
            date_bin(make_interval(secs => ${bucketSec}), ${params.to}::timestamptz, to_timestamp(${originEpoch})),
            make_interval(secs => ${bucketSec})
          ) AS bucket_ts
        ),
        agg AS (
          SELECT
            date_bin(make_interval(secs => ${bucketSec}), started_at, to_timestamp(${originEpoch})) AS bucket_ts,
            COUNT(*) FILTER (WHERE outcome = 'SUCCESS')::bigint AS successful_checks,
            COUNT(*) FILTER (WHERE outcome = 'FAILURE')::bigint AS failed_checks,
            COUNT(*)::bigint AS total_checks,
            AVG(latency_ms)::float8 AS avg_latency,
            PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms)::float8 AS p95_latency
          FROM health_checks
          WHERE workspace_id = ${params.workspaceId}::uuid
            AND project_id = ${params.projectId}::uuid
            AND environment_id = ${params.environmentId}::uuid
            AND service_id = ${params.serviceId}::uuid
            AND trigger_type = 'SCHEDULED'
            AND started_at >= ${params.from}
            AND started_at <= ${params.to}
            AND (failure_category IS NULL OR failure_category NOT IN ('INTERNAL_ERROR', 'TARGET_DISALLOWED'))
          GROUP BY 1
        )
        SELECT
          s.bucket_ts,
          COALESCE(a.successful_checks, 0)::bigint AS successful_checks,
          COALESCE(a.failed_checks, 0)::bigint AS failed_checks,
          COALESCE(a.total_checks, 0)::bigint AS total_checks,
          a.avg_latency,
          a.p95_latency
        FROM series s
        LEFT JOIN agg a ON a.bucket_ts = s.bucket_ts
        ORDER BY s.bucket_ts ASC
      `;

      return rows.map((row) => {
        const total = Number(row.total_checks);
        const successful = Number(row.successful_checks);
        const failed = Number(row.failed_checks);
        return {
          timestamp: row.bucket_ts.toISOString(),
          successfulChecks: successful,
          failedChecks: failed,
          totalChecks: total,
          averageLatencyMs: row.avg_latency != null ? Math.round(row.avg_latency) : null,
          p95LatencyMs: row.p95_latency != null ? Math.round(row.p95_latency) : null,
          successPercentage: total > 0 ? Math.round((successful / total) * 10000) / 100 : null,
          monitoringCoverage: total > 0,
        };
      });
    },

    async getEnvironmentOverviewCounts(
      db: DbClient,
      params: { workspaceId: string; projectId: string; environmentId: string },
    ) {
      const rows = await db.monitoredService.groupBy({
        by: ['currentStatus'],
        where: {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          archivedAt: null,
        },
        _count: { _all: true },
      });

      const counts = { total: 0, healthy: 0, degraded: 0, down: 0, paused: 0, unknown: 0 };
      for (const row of rows) {
        const c = row._count._all;
        counts.total += c;
        if (row.currentStatus === 'HEALTHY') counts.healthy += c;
        else if (row.currentStatus === 'DEGRADED') counts.degraded += c;
        else if (row.currentStatus === 'DOWN') counts.down += c;
        else if (row.currentStatus === 'PAUSED') counts.paused += c;
        else counts.unknown += c;
      }
      return counts;
    },

    /**
     * Computes environment-level percentiles directly from eligible raw check rows
     * (never by averaging per-service P95s).
     */
    async getEnvironmentScheduledStats(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        from: Date;
        to: Date;
      },
    ) {
      const rows = await db.$queryRaw<
        Array<{
          total_checks: bigint;
          successful_checks: bigint;
          failed_checks: bigint;
          avg_latency: number | null;
          p95_latency: number | null;
          last_checked_at: Date | null;
        }>
      >`
        SELECT
          COUNT(*)::bigint AS total_checks,
          COUNT(*) FILTER (WHERE hc.outcome = 'SUCCESS')::bigint AS successful_checks,
          COUNT(*) FILTER (WHERE hc.outcome = 'FAILURE')::bigint AS failed_checks,
          AVG(hc.latency_ms)::float8 AS avg_latency,
          PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY hc.latency_ms)::float8 AS p95_latency,
          MAX(hc.completed_at) AS last_checked_at
        FROM health_checks hc
        INNER JOIN monitored_services ms
          ON ms.id = hc.service_id AND ms.archived_at IS NULL
        WHERE hc.workspace_id = ${params.workspaceId}::uuid
          AND hc.project_id = ${params.projectId}::uuid
          AND hc.environment_id = ${params.environmentId}::uuid
          AND hc.trigger_type = 'SCHEDULED'
          AND hc.started_at >= ${params.from}
          AND hc.started_at <= ${params.to}
          AND (hc.failure_category IS NULL OR hc.failure_category NOT IN ('INTERNAL_ERROR', 'TARGET_DISALLOWED'))
      `;
      const row = rows[0];
      return {
        totalCompletedChecks: Number(row?.total_checks ?? 0n),
        successfulChecks: Number(row?.successful_checks ?? 0n),
        failedChecks: Number(row?.failed_checks ?? 0n),
        averageLatencyMs: row?.avg_latency != null ? Math.round(row.avg_latency) : null,
        p95LatencyMs: row?.p95_latency != null ? Math.round(row.p95_latency) : null,
        lastCheckedAt: row?.last_checked_at ? row.last_checked_at.toISOString() : null,
      };
    },

    async getEnvironmentScheduledTimeSeries(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        from: Date;
        to: Date;
        bucketSeconds: number;
      },
    ) {
      const originEpoch = Math.floor(params.from.getTime() / 1000);
      const bucketSec = Math.floor(params.bucketSeconds);
      const rows = await db.$queryRaw<
        Array<{
          bucket_ts: Date;
          successful_checks: bigint;
          failed_checks: bigint;
          total_checks: bigint;
          avg_latency: number | null;
          p95_latency: number | null;
        }>
      >`
        WITH series AS (
          SELECT generate_series(
            date_bin(make_interval(secs => ${bucketSec}), ${params.from}::timestamptz, to_timestamp(${originEpoch})),
            date_bin(make_interval(secs => ${bucketSec}), ${params.to}::timestamptz, to_timestamp(${originEpoch})),
            make_interval(secs => ${bucketSec})
          ) AS bucket_ts
        ),
        agg AS (
          SELECT
            date_bin(make_interval(secs => ${bucketSec}), hc.started_at, to_timestamp(${originEpoch})) AS bucket_ts,
            COUNT(*) FILTER (WHERE hc.outcome = 'SUCCESS')::bigint AS successful_checks,
            COUNT(*) FILTER (WHERE hc.outcome = 'FAILURE')::bigint AS failed_checks,
            COUNT(*)::bigint AS total_checks,
            AVG(hc.latency_ms)::float8 AS avg_latency,
            PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY hc.latency_ms)::float8 AS p95_latency
          FROM health_checks hc
          INNER JOIN monitored_services ms
            ON ms.id = hc.service_id AND ms.archived_at IS NULL
          WHERE hc.workspace_id = ${params.workspaceId}::uuid
            AND hc.project_id = ${params.projectId}::uuid
            AND hc.environment_id = ${params.environmentId}::uuid
            AND hc.trigger_type = 'SCHEDULED'
            AND hc.started_at >= ${params.from}
            AND hc.started_at <= ${params.to}
            AND (hc.failure_category IS NULL OR hc.failure_category NOT IN ('INTERNAL_ERROR', 'TARGET_DISALLOWED'))
          GROUP BY 1
        )
        SELECT
          s.bucket_ts,
          COALESCE(a.successful_checks, 0)::bigint AS successful_checks,
          COALESCE(a.failed_checks, 0)::bigint AS failed_checks,
          COALESCE(a.total_checks, 0)::bigint AS total_checks,
          a.avg_latency,
          a.p95_latency
        FROM series s
        LEFT JOIN agg a ON a.bucket_ts = s.bucket_ts
        ORDER BY s.bucket_ts ASC
      `;

      return rows.map((row) => {
        const total = Number(row.total_checks);
        const successful = Number(row.successful_checks);
        const failed = Number(row.failed_checks);
        return {
          timestamp: row.bucket_ts.toISOString(),
          successfulChecks: successful,
          failedChecks: failed,
          totalChecks: total,
          averageLatencyMs: row.avg_latency != null ? Math.round(row.avg_latency) : null,
          p95LatencyMs: row.p95_latency != null ? Math.round(row.p95_latency) : null,
          successPercentage: total > 0 ? Math.round((successful / total) * 10000) / 100 : null,
          monitoringCoverage: total > 0,
        };
      });
    },
  };
}

export type HealthCheckRepository = ReturnType<typeof createHealthCheckRepository>;
