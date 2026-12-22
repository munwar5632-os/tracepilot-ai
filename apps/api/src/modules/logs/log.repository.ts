import type { LogLevel, Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../lib/prisma.js';
import type { LogCursor } from './log.validation.js';

export interface LogFilterParams {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  from: Date;
  to: Date;
  serviceId?: string;
  levels?: LogLevel[];
  search?: string;
  source?: string;
  requestId?: string;
  traceId?: string;
  httpStatusCode?: number;
}

export interface InsertLogRecordInput {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  eventId: string | null;
  timestamp: Date;
  level: LogLevel;
  message: string;
  source: string | null;
  requestId: string | null;
  traceId: string | null;
  spanId: string | null;
  httpMethod: string | null;
  httpRoute: string | null;
  httpStatusCode: number | null;
  durationMs: number | null;
  errorType: string | null;
  stackTrace: string | null;
  metadata: Prisma.InputJsonValue | null;
}

const CREDENTIAL_SELECT = {
  id: true,
  workspaceId: true,
  projectId: true,
  environmentId: true,
  serviceId: true,
  name: true,
  keyId: true,
  keyPrefix: true,
  scopes: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const LOG_ENTRY_SELECT = {
  id: true,
  workspaceId: true,
  projectId: true,
  environmentId: true,
  serviceId: true,
  eventId: true,
  timestamp: true,
  ingestedAt: true,
  level: true,
  message: true,
  source: true,
  requestId: true,
  traceId: true,
  spanId: true,
  httpMethod: true,
  httpRoute: true,
  httpStatusCode: true,
  durationMs: true,
  errorType: true,
  stackTrace: true,
  metadata: true,
  service: {
    select: {
      id: true,
      name: true,
      slug: true,
      archivedAt: true,
    },
  },
} as const;

function buildLogWhere(
  filters: LogFilterParams,
  cursor?: LogCursor | null,
): Prisma.LogEntryWhereInput {
  const where: Prisma.LogEntryWhereInput = {
    workspaceId: filters.workspaceId,
    projectId: filters.projectId,
    environmentId: filters.environmentId,
    timestamp: {
      gte: filters.from,
      lte: filters.to,
    },
  };
  if (filters.serviceId) where.serviceId = filters.serviceId;
  if (filters.levels && filters.levels.length > 0) {
    where.level = { in: filters.levels };
  }
  if (filters.source) {
    where.source = { contains: filters.source, mode: 'insensitive' };
  }
  if (filters.requestId) where.requestId = filters.requestId;
  if (filters.traceId) where.traceId = filters.traceId;
  if (typeof filters.httpStatusCode === 'number') {
    where.httpStatusCode = filters.httpStatusCode;
  }
  if (filters.search) {
    where.message = { contains: filters.search, mode: 'insensitive' };
  }
  if (cursor) {
    const cursorTs = new Date(cursor.timestamp);
    where.AND = [
      {
        OR: [{ timestamp: { lt: cursorTs } }, { timestamp: cursorTs, id: { lt: cursor.id } }],
      },
    ];
  }
  return where;
}

export function createLogRepository(prisma: PrismaClient) {
  return {
    async findActiveCredentialByKeyId(keyId: string) {
      return prisma.serviceIngestionCredential.findFirst({
        where: {
          keyId,
          revokedAt: null,
          service: { archivedAt: null },
          project: { archivedAt: null },
          workspace: { archivedAt: null },
        },
        select: {
          id: true,
          workspaceId: true,
          projectId: true,
          environmentId: true,
          serviceId: true,
          keyId: true,
          keyHash: true,
          scopes: true,
          revokedAt: true,
          service: {
            select: {
              id: true,
              name: true,
              archivedAt: true,
            },
          },
        },
      });
    },

    async touchCredentialLastUsed(id: string) {
      await prisma.serviceIngestionCredential.update({
        where: { id },
        data: { lastUsedAt: new Date() },
        select: { id: true },
      });
    },

    async listCredentials(scope: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
    }) {
      return prisma.serviceIngestionCredential.findMany({
        where: {
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          serviceId: scope.serviceId,
        },
        orderBy: [{ createdAt: 'desc' }],
        select: CREDENTIAL_SELECT,
      });
    },

    async createCredential(data: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      name: string;
      keyId: string;
      keyPrefix: string;
      keyHash: string;
      scopes?: string[];
      createdById: string;
    }) {
      return prisma.serviceIngestionCredential.create({
        data,
        select: CREDENTIAL_SELECT,
      });
    },

    async findCredentialById(scope: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      credentialId: string;
    }) {
      return prisma.serviceIngestionCredential.findFirst({
        where: {
          id: scope.credentialId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          serviceId: scope.serviceId,
        },
        select: CREDENTIAL_SELECT,
      });
    },

    async revokeCredential(id: string, revokedById: string) {
      return prisma.serviceIngestionCredential.update({
        where: { id },
        data: { revokedAt: new Date(), revokedById },
        select: CREDENTIAL_SELECT,
      });
    },

    async rotateCredential(
      oldCredentialId: string,
      revokedById: string,
      next: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
        name: string;
        keyId: string;
        keyPrefix: string;
        keyHash: string;
        scopes?: string[];
        createdById: string;
      },
    ) {
      return prisma.$transaction(async (tx) => {
        const revoked = await tx.serviceIngestionCredential.update({
          where: { id: oldCredentialId },
          data: { revokedAt: new Date(), revokedById },
          select: CREDENTIAL_SELECT,
        });
        const created = await tx.serviceIngestionCredential.create({
          data: next,
          select: CREDENTIAL_SELECT,
        });
        return { revoked, created };
      });
    },

    /**
     * Inserts each sanitized log row using PostgreSQL ON CONFLICT (service_id, event_id) DO NOTHING.
     * Returns only the newly inserted rows (preserving exact accepted vs duplicate counts).
     */
    async insertLogsIdempotent(rows: InsertLogRecordInput[]) {
      const inserted: Array<{
        id: string;
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
        eventId: string | null;
        timestamp: Date;
        ingestedAt: Date;
        level: LogLevel;
        message: string;
        source: string | null;
        requestId: string | null;
        traceId: string | null;
        spanId: string | null;
        httpMethod: string | null;
        httpRoute: string | null;
        httpStatusCode: number | null;
        durationMs: number | null;
        errorType: string | null;
        stackTrace: string | null;
        metadata: unknown;
      }> = [];
      let duplicates = 0;

      for (const row of rows) {
        const metadataJson = row.metadata === null ? null : JSON.stringify(row.metadata);
        const result = await prisma.$queryRaw<
          Array<{
            id: string;
            workspace_id: string;
            project_id: string;
            environment_id: string;
            service_id: string;
            event_id: string | null;
            timestamp: Date;
            ingested_at: Date;
            level: LogLevel;
            message: string;
            source: string | null;
            request_id: string | null;
            trace_id: string | null;
            span_id: string | null;
            http_method: string | null;
            http_route: string | null;
            http_status_code: number | null;
            duration_ms: number | null;
            error_type: string | null;
            stack_trace: string | null;
            metadata: unknown;
          }>
        >`
          INSERT INTO "log_entries" (
            "workspace_id", "project_id", "environment_id", "service_id",
            "event_id", "timestamp", "level", "message", "source",
            "request_id", "trace_id", "span_id",
            "http_method", "http_route", "http_status_code", "duration_ms",
            "error_type", "stack_trace", "metadata"
          ) VALUES (
            ${row.workspaceId}::uuid, ${row.projectId}::uuid, ${row.environmentId}::uuid, ${row.serviceId}::uuid,
            ${row.eventId}, ${row.timestamp}, ${row.level}::"log_level", ${row.message}, ${row.source},
            ${row.requestId}, ${row.traceId}, ${row.spanId},
            ${row.httpMethod}, ${row.httpRoute}, ${row.httpStatusCode}, ${row.durationMs},
            ${row.errorType}, ${row.stackTrace}, ${metadataJson}::jsonb
          )
          ON CONFLICT ("service_id", "event_id") DO NOTHING
          RETURNING
            "id", "workspace_id", "project_id", "environment_id", "service_id",
            "event_id", "timestamp", "ingested_at", "level", "message", "source",
            "request_id", "trace_id", "span_id",
            "http_method", "http_route", "http_status_code", "duration_ms",
            "error_type", "stack_trace", "metadata"
        `;
        const rec = result[0];
        if (!rec) {
          duplicates += 1;
        } else {
          inserted.push({
            id: rec.id,
            workspaceId: rec.workspace_id,
            projectId: rec.project_id,
            environmentId: rec.environment_id,
            serviceId: rec.service_id,
            eventId: rec.event_id,
            timestamp: rec.timestamp,
            ingestedAt: rec.ingested_at,
            level: rec.level,
            message: rec.message,
            source: rec.source,
            requestId: rec.request_id,
            traceId: rec.trace_id,
            spanId: rec.span_id,
            httpMethod: rec.http_method,
            httpRoute: rec.http_route,
            httpStatusCode: rec.http_status_code,
            durationMs: rec.duration_ms,
            errorType: rec.error_type,
            stackTrace: rec.stack_trace,
            metadata: rec.metadata,
          });
        }
      }

      return { inserted, duplicates };
    },

    async listLogs(filters: LogFilterParams, cursor: LogCursor | null, limit: number) {
      const where = buildLogWhere(filters, cursor);
      const rows = await prisma.logEntry.findMany({
        where,
        orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: LOG_ENTRY_SELECT,
      });
      const hasMore = rows.length > limit;
      const items = hasMore ? rows.slice(0, limit) : rows;
      return { items, hasMore };
    },

    async findLogById(scope: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      logId: string;
    }) {
      return prisma.logEntry.findFirst({
        where: {
          id: scope.logId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
        },
        select: LOG_ENTRY_SELECT,
      });
    },

    async getSeveritySummary(filters: LogFilterParams) {
      const where = buildLogWhere(filters, null);
      const groups = await prisma.logEntry.groupBy({
        by: ['level'],
        where,
        _count: { _all: true },
      });
      const counts = {
        total: 0,
        TRACE: 0,
        DEBUG: 0,
        INFO: 0,
        WARN: 0,
        ERROR: 0,
        FATAL: 0,
      };
      for (const g of groups) {
        const c = g._count._all;
        counts[g.level] = c;
        counts.total += c;
      }
      return counts;
    },

    async getVolumeTimeSeries(filters: LogFilterParams, bucketSeconds: number) {
      const searchLike = filters.search ? `%${filters.search}%` : null;
      const sourceLike = filters.source ? `%${filters.source}%` : null;
      const levelsArr = filters.levels && filters.levels.length > 0 ? filters.levels : null;

      const rows = await prisma.$queryRaw<
        Array<{
          bucket: Date;
          trace_count: number;
          debug_count: number;
          info_count: number;
          warn_count: number;
          error_count: number;
          fatal_count: number;
          total_count: number;
        }>
      >`
        SELECT
          b.bucket,
          COALESCE(COUNT(l.id) FILTER (WHERE l.level = 'TRACE'), 0)::int AS trace_count,
          COALESCE(COUNT(l.id) FILTER (WHERE l.level = 'DEBUG'), 0)::int AS debug_count,
          COALESCE(COUNT(l.id) FILTER (WHERE l.level = 'INFO'), 0)::int AS info_count,
          COALESCE(COUNT(l.id) FILTER (WHERE l.level = 'WARN'), 0)::int AS warn_count,
          COALESCE(COUNT(l.id) FILTER (WHERE l.level = 'ERROR'), 0)::int AS error_count,
          COALESCE(COUNT(l.id) FILTER (WHERE l.level = 'FATAL'), 0)::int AS fatal_count,
          COALESCE(COUNT(l.id), 0)::int AS total_count
        FROM generate_series(
          date_bin(make_interval(secs => ${bucketSeconds}), ${filters.from}::timestamptz, '1970-01-01'::timestamptz),
          date_bin(make_interval(secs => ${bucketSeconds}), ${filters.to}::timestamptz, '1970-01-01'::timestamptz),
          make_interval(secs => ${bucketSeconds})
        ) AS b(bucket)
        LEFT JOIN "log_entries" l
          ON date_bin(make_interval(secs => ${bucketSeconds}), l."timestamp", '1970-01-01'::timestamptz) = b.bucket
          AND l."workspace_id" = ${filters.workspaceId}::uuid
          AND l."project_id" = ${filters.projectId}::uuid
          AND l."environment_id" = ${filters.environmentId}::uuid
          AND l."timestamp" >= ${filters.from}::timestamptz
          AND l."timestamp" <= ${filters.to}::timestamptz
          AND (${filters.serviceId ?? null}::uuid IS NULL OR l."service_id" = ${filters.serviceId ?? null}::uuid)
          AND (${levelsArr}::text[] IS NULL OR l."level"::text = ANY(${levelsArr}::text[]))
          AND (${filters.requestId ?? null}::text IS NULL OR l."request_id" = ${filters.requestId ?? null}::text)
          AND (${filters.traceId ?? null}::text IS NULL OR l."trace_id" = ${filters.traceId ?? null}::text)
          AND (${filters.httpStatusCode ?? null}::int IS NULL OR l."http_status_code" = ${filters.httpStatusCode ?? null}::int)
          AND (${searchLike}::text IS NULL OR l."message" ILIKE ${searchLike}::text)
          AND (${sourceLike}::text IS NULL OR l."source" ILIKE ${sourceLike}::text)
        GROUP BY b.bucket
        ORDER BY b.bucket ASC
      `;

      return rows.map((r) => ({
        bucket: r.bucket.toISOString(),
        TRACE: r.trace_count,
        DEBUG: r.debug_count,
        INFO: r.info_count,
        WARN: r.warn_count,
        ERROR: r.error_count,
        FATAL: r.fatal_count,
        total: r.total_count,
      }));
    },

    async deleteExpiredLogsBatch(cutoff: Date, batchSize: number): Promise<number> {
      const deleted = await prisma.$executeRaw`
        WITH victim AS (
          SELECT "id"
          FROM "log_entries"
          WHERE "ingested_at" < ${cutoff}::timestamptz
          ORDER BY "ingested_at" ASC
          LIMIT ${batchSize}
        )
        DELETE FROM "log_entries" l
        USING victim v
        WHERE l."id" = v."id"
      `;
      return Number(deleted);
    },
  };
}

export type LogRepository = ReturnType<typeof createLogRepository>;
