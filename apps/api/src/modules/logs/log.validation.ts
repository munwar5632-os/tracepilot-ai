import { z } from 'zod';

export const LOG_LEVELS = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'] as const;
export type LogLevelInput = (typeof LOG_LEVELS)[number];

export const LOG_TIME_RANGES = ['5m', '15m', '1h', '6h', '24h', '7d', 'custom'] as const;
export type LogTimeRange = (typeof LOG_TIME_RANGES)[number];

const OPTIONAL_SHORT_STR = z
  .string()
  .trim()
  .max(128)
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

export const singleLogEventSchema = z.object({
  eventId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9._:-]+$/, 'eventId contains invalid characters')
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  timestamp: z
    .string()
    .datetime({ offset: true })
    .refine((val) => {
      const ms = Date.parse(val);
      const now = Date.now();
      // Reject timestamps more than 7 days in the past or 15 minutes in the future.
      return ms >= now - 8 * 86_400_000 && ms <= now + 15 * 60_000;
    }, 'timestamp is outside allowed ingestion window'),
  level: z.string().trim().toUpperCase().pipe(z.enum(LOG_LEVELS)),
  message: z.string().trim().min(1, 'message is required').max(2000),
  source: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  requestId: OPTIONAL_SHORT_STR,
  traceId: OPTIONAL_SHORT_STR,
  spanId: OPTIONAL_SHORT_STR,
  httpMethod: z
    .string()
    .trim()
    .toUpperCase()
    .max(16)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  httpRoute: z
    .string()
    .trim()
    .max(512)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  httpStatusCode: z.coerce.number().int().min(100).max(599).optional().nullable(),
  durationMs: z.coerce.number().int().min(0).max(3_600_000).optional().nullable(),
  errorType: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  stackTrace: z.string().max(16_000).optional().nullable(),
  metadata: z.record(z.string(), z.unknown()).optional().nullable(),
});

export type SingleLogEventInput = z.infer<typeof singleLogEventSchema>;

export function createIngestBodySchema(maxBatchSize: number) {
  return z.union([
    z.object({
      events: z.array(singleLogEventSchema).min(1).max(maxBatchSize),
    }),
    singleLogEventSchema,
  ]);
}

export const credentialServiceParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
  serviceId: z.string().uuid(),
});

export const credentialParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
  serviceId: z.string().uuid(),
  credentialId: z.string().uuid(),
});

export const CREDENTIAL_SCOPES = ['logs:write', 'metrics:write'] as const;
export type CredentialScope = (typeof CREDENTIAL_SCOPES)[number];

export const createCredentialBodySchema = z.object({
  name: z.string().trim().min(1, 'Credential name is required').max(80),
  scopes: z
    .array(z.enum(CREDENTIAL_SCOPES))
    .min(1)
    .max(2)
    .default(['logs:write'])
    .transform((arr) => Array.from(new Set(arr))),
});

export const logEnvironmentParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
});

export const logDetailParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
  logId: z.string().uuid(),
});

export const listLogsQuerySchema = z.object({
  range: z.enum(LOG_TIME_RANGES).default('1h'),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  serviceId: z.string().uuid().optional(),
  levels: z
    .string()
    .optional()
    .transform((raw) => {
      if (!raw) return undefined;
      const parts = raw
        .split(',')
        .map((p) => p.trim().toUpperCase())
        .filter((p) => (LOG_LEVELS as readonly string[]).includes(p));
      return parts.length > 0 ? (parts as LogLevelInput[]) : undefined;
    }),
  search: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  source: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  requestId: z
    .string()
    .trim()
    .max(128)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  traceId: z
    .string()
    .trim()
    .max(128)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  httpStatusCode: z.coerce.number().int().min(100).max(599).optional(),
  cursor: z.string().max(256).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ListLogsQueryInput = z.infer<typeof listLogsQuerySchema>;

export const logSummaryQuerySchema = listLogsQuerySchema.omit({ cursor: true, limit: true });
export type LogSummaryQueryInput = z.infer<typeof logSummaryQuerySchema>;

export interface LogCursor {
  timestamp: string;
  id: string;
}

export function encodeLogCursor(cursor: LogCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

export function decodeLogCursor(raw: string | undefined): LogCursor | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      timestamp?: unknown;
      id?: unknown;
    };
    if (
      typeof parsed.timestamp === 'string' &&
      !Number.isNaN(Date.parse(parsed.timestamp)) &&
      typeof parsed.id === 'string' &&
      z.string().uuid().safeParse(parsed.id).success
    ) {
      return { timestamp: parsed.timestamp, id: parsed.id };
    }
    return null;
  } catch {
    return null;
  }
}

export function resolveLogTimeWindow(
  range: LogTimeRange,
  fromIso?: string,
  toIso?: string,
  now = new Date(),
): { from: Date; to: Date; bucketSeconds: number } {
  const MAX_RANGE_MS = 31 * 86_400_000;
  if (range === 'custom' && fromIso && toIso) {
    const from = new Date(fromIso);
    const to = new Date(toIso);
    if (from >= to) {
      return {
        from: new Date(now.getTime() - 3_600_000),
        to: now,
        bucketSeconds: 120,
      };
    }
    const clampedFrom =
      to.getTime() - from.getTime() > MAX_RANGE_MS ? new Date(to.getTime() - MAX_RANGE_MS) : from;
    const spanSec = Math.max(60, Math.round((to.getTime() - clampedFrom.getTime()) / 1000));
    const bucketSeconds =
      spanSec <= 600
        ? 15
        : spanSec <= 1800
          ? 30
          : spanSec <= 7200
            ? 120
            : spanSec <= 28_800
              ? 600
              : spanSec <= 86_400
                ? 1800
                : 14_400;
    return { from: clampedFrom, to, bucketSeconds };
  }

  const presetMap: Record<
    Exclude<LogTimeRange, 'custom'>,
    { ms: number; bucketSeconds: number }
  > = {
    '5m': { ms: 5 * 60_000, bucketSeconds: 15 },
    '15m': { ms: 15 * 60_000, bucketSeconds: 30 },
    '1h': { ms: 3_600_000, bucketSeconds: 120 },
    '6h': { ms: 6 * 3_600_000, bucketSeconds: 600 },
    '24h': { ms: 24 * 3_600_000, bucketSeconds: 1800 },
    '7d': { ms: 7 * 86_400_000, bucketSeconds: 14_400 },
  };
  const cfg = presetMap[range === 'custom' ? '1h' : range];
  return {
    from: new Date(now.getTime() - cfg.ms),
    to: now,
    bucketSeconds: cfg.bucketSeconds,
  };
}
