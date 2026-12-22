import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const checkOutcomeSchema = z.enum(['SUCCESS', 'FAILURE']);
export const checkTriggerTypeSchema = z.enum(['MANUAL', 'SCHEDULED']);
export const failureCategorySchema = z.enum([
  'TIMEOUT',
  'CONNECTION_ERROR',
  'DNS_ERROR',
  'TLS_ERROR',
  'UNEXPECTED_STATUS',
  'TARGET_DISALLOWED',
  'INTERNAL_ERROR',
]);

export const listHealthChecksQuerySchema = paginationQuerySchema
  .omit({ search: true })
  .extend({
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
    outcome: checkOutcomeSchema.optional(),
    failureCategory: failureCategorySchema.optional(),
    triggerType: checkTriggerTypeSchema.optional(),
  })
  .refine(
    (data) => {
      if (data.from && data.to) return new Date(data.from) <= new Date(data.to);
      return true;
    },
    { message: 'from must be earlier than or equal to to.', path: ['from'] },
  );

export const checkNowBodySchema = z
  .object({
    executionId: z
      .string()
      .trim()
      .min(8, 'executionId must be at least 8 characters.')
      .max(128, 'executionId must be at most 128 characters.')
      .regex(/^[A-Za-z0-9:_-]+$/, 'executionId contains invalid characters.')
      .optional(),
  })
  .strict()
  .optional();

export const statsRangeSchema = z.enum(['5m', '15m', '1h', '6h', '24h', '7d', '30d']);
export const timeSeriesBucketSchema = z.enum(['15s', '30s', '1m', '5m', '15m', '1h', '1d']);

export const RANGE_DURATION_MS: Record<z.infer<typeof statsRangeSchema>, number> = {
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '1h': 3600_000,
  '6h': 6 * 3600_000,
  '24h': 24 * 3600_000,
  '7d': 7 * 86_400_000,
  '30d': 30 * 86_400_000,
};

export const BUCKET_DURATION_MS: Record<z.infer<typeof timeSeriesBucketSchema>, number> = {
  '15s': 15_000,
  '30s': 30_000,
  '1m': 60_000,
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '1h': 3600_000,
  '1d': 86_400_000,
};

export const DEFAULT_BUCKET_FOR_RANGE: Record<
  z.infer<typeof statsRangeSchema>,
  z.infer<typeof timeSeriesBucketSchema>
> = {
  '5m': '15s',
  '15m': '30s',
  '1h': '1m',
  '6h': '5m',
  '24h': '15m',
  '7d': '1h',
  '30d': '1d',
};

export const MAX_TIMESERIES_BUCKETS = 360;

export const statisticsQuerySchema = z
  .object({
    range: statsRangeSchema.default('24h'),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .refine(
    (data) => {
      if (data.from && data.to) return new Date(data.from) < new Date(data.to);
      return true;
    },
    { message: 'from must be earlier than to.', path: ['from'] },
  );

export const timeSeriesQuerySchema = z
  .object({
    range: statsRangeSchema.default('24h'),
    bucket: timeSeriesBucketSchema.optional(),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .refine(
    (data) => {
      if (data.from && data.to) return new Date(data.from) < new Date(data.to);
      return true;
    },
    { message: 'from must be earlier than to.', path: ['from'] },
  )
  .refine(
    (data) => {
      const effectiveBucket = data.bucket ?? DEFAULT_BUCKET_FOR_RANGE[data.range];
      const rangeMs =
        data.from && data.to
          ? new Date(data.to).getTime() - new Date(data.from).getTime()
          : RANGE_DURATION_MS[data.range];
      const bucketCount = Math.ceil(rangeMs / BUCKET_DURATION_MS[effectiveBucket]);
      return bucketCount >= 1 && bucketCount <= MAX_TIMESERIES_BUCKETS;
    },
    {
      message: `Requested range and bucket combination exceeds ${MAX_TIMESERIES_BUCKETS} buckets.`,
      path: ['bucket'],
    },
  );

export type ListHealthChecksQuery = z.infer<typeof listHealthChecksQuerySchema>;
export type CheckNowBody = z.infer<typeof checkNowBodySchema>;
export type StatisticsQuery = z.infer<typeof statisticsQuerySchema>;
export type TimeSeriesQuery = z.infer<typeof timeSeriesQuerySchema>;
