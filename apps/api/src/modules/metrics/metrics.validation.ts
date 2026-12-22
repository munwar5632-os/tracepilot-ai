import { z } from 'zod';
import { DEFAULT_LATENCY_BOUNDS_MS, isCompatibleHistogramBounds } from './metrics-math.js';

export const METRIC_TIME_RANGES = ['5m', '15m', '1h', '6h', '24h', '7d', 'custom'] as const;
export type MetricTimeRange = (typeof METRIC_TIME_RANGES)[number];

const nonNegInt = z.number().int().finite().min(0).max(1_000_000_000);
const nonNegFinite = z.number().finite().min(0);

export const singleMetricIntervalSchema = z
  .object({
    eventId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/, 'eventId contains invalid characters'),
    instanceId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/, 'instanceId contains invalid characters'),
    intervalStart: z.string().datetime({ offset: true }),
    intervalEnd: z.string().datetime({ offset: true }),
    totalRequests: nonNegInt,
    successfulRequests: nonNegInt,
    failedRequests: nonNegInt,
    status1xx: nonNegInt.default(0),
    status2xx: nonNegInt.default(0),
    status3xx: nonNegInt.default(0),
    status4xx: nonNegInt.default(0),
    status5xx: nonNegInt.default(0),
    durationSumMs: nonNegFinite,
    durationCount: nonNegInt,
    durationMinMs: nonNegFinite.nullable().optional().default(null),
    durationMaxMs: nonNegFinite.nullable().optional().default(null),
    histogramBoundsMs: z
      .array(z.number().finite().positive())
      .default([...DEFAULT_LATENCY_BOUNDS_MS]),
    histogramCounts: z.array(nonNegInt),
    cpuPercent: z.number().finite().min(0).max(10_000).nullable().optional().default(null),
    cpuCoreCount: z.number().int().min(1).max(1024).nullable().optional().default(null),
    memoryRssBytes: nonNegInt.nullable().optional().default(null),
    memoryHeapUsedBytes: nonNegInt.nullable().optional().default(null),
    memoryHeapTotalBytes: nonNegInt.nullable().optional().default(null),
    processUptimeSeconds: nonNegInt.nullable().optional().default(null),
  })
  .superRefine((v, ctx) => {
    const startMs = Date.parse(v.intervalStart);
    const endMs = Date.parse(v.intervalEnd);
    const nowMs = Date.now();
    if (endMs <= startMs) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['intervalEnd'],
        message: 'intervalEnd must be after intervalStart',
      });
    }
    if (endMs - startMs > 3_600_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['intervalEnd'],
        message: 'Reporting interval cannot exceed 1 hour',
      });
    }
    if (endMs > nowMs + 15 * 60_000 || startMs < nowMs - 8 * 86_400_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['intervalEnd'],
        message: 'Interval timestamps are outside allowed ingestion window',
      });
    }
    if (v.successfulRequests + v.failedRequests !== v.totalRequests) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['totalRequests'],
        message: 'successfulRequests + failedRequests must equal totalRequests',
      });
    }
    const statusSum = v.status1xx + v.status2xx + v.status3xx + v.status4xx + v.status5xx;
    if (statusSum !== v.totalRequests) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['status2xx'],
        message: 'Sum of HTTP status class counts must equal totalRequests',
      });
    }
    if (!isCompatibleHistogramBounds(v.histogramBoundsMs)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['histogramBoundsMs'],
        message: `histogramBoundsMs must match canonical bounds [${DEFAULT_LATENCY_BOUNDS_MS.join(', ')}]`,
      });
    }
    if (v.histogramCounts.length !== v.histogramBoundsMs.length + 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['histogramCounts'],
        message: 'histogramCounts length must equal histogramBoundsMs length + 1',
      });
    }
    const histSum = v.histogramCounts.reduce((a, b) => a + b, 0);
    if (histSum !== v.durationCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['histogramCounts'],
        message: 'Sum of histogramCounts must equal durationCount',
      });
    }
    if (v.durationCount > v.totalRequests) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['durationCount'],
        message: 'durationCount cannot exceed totalRequests',
      });
    }
  });

export type SingleMetricIntervalInput = z.infer<typeof singleMetricIntervalSchema>;

export function createMetricsIngestBodySchema(maxBatchSize = 50) {
  return z.union([
    z.object({
      intervals: z.array(singleMetricIntervalSchema).min(1).max(maxBatchSize),
    }),
    singleMetricIntervalSchema,
  ]);
}

export const metricsEnvironmentParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
});

export const metricsServiceParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
  serviceId: z.string().uuid(),
});

export const metricsQuerySchema = z.object({
  range: z.enum(METRIC_TIME_RANGES).default('1h'),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  serviceId: z.string().uuid().optional(),
  instanceId: z
    .string()
    .trim()
    .max(128)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export type MetricsQueryInput = z.infer<typeof metricsQuerySchema>;

export function resolveMetricTimeWindow(
  range: MetricTimeRange,
  fromIso?: string,
  toIso?: string,
  now = new Date(),
): { from: Date; to: Date; bucketSeconds: number } {
  const MAX_RANGE_MS = 31 * 86_400_000;
  if (range === 'custom' && fromIso && toIso) {
    const from = new Date(fromIso);
    const to = new Date(toIso);
    if (from >= to) {
      return { from: new Date(now.getTime() - 3_600_000), to: now, bucketSeconds: 60 };
    }
    const clampedFrom =
      to.getTime() - from.getTime() > MAX_RANGE_MS ? new Date(to.getTime() - MAX_RANGE_MS) : from;
    const spanSec = Math.max(60, Math.round((to.getTime() - clampedFrom.getTime()) / 1000));
    const bucketSeconds =
      spanSec <= 360
        ? 10
        : spanSec <= 960
          ? 30
          : spanSec <= 3600
            ? 60
            : spanSec <= 21_600
              ? 300
              : spanSec <= 86_400
                ? 900
                : 3600;
    return { from: clampedFrom, to, bucketSeconds };
  }

  const presetMap: Record<
    Exclude<MetricTimeRange, 'custom'>,
    { ms: number; bucketSeconds: number }
  > = {
    '5m': { ms: 5 * 60_000, bucketSeconds: 10 },
    '15m': { ms: 15 * 60_000, bucketSeconds: 30 },
    '1h': { ms: 3_600_000, bucketSeconds: 60 },
    '6h': { ms: 6 * 3_600_000, bucketSeconds: 300 },
    '24h': { ms: 24 * 3_600_000, bucketSeconds: 900 },
    '7d': { ms: 7 * 86_400_000, bucketSeconds: 3600 },
  };
  const cfg = presetMap[range === 'custom' ? '1h' : range];
  return {
    from: new Date(now.getTime() - cfg.ms),
    to: now,
    bucketSeconds: cfg.bucketSeconds,
  };
}
