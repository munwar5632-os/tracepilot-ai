import { z } from 'zod';

export const overallHealthStatusSchema = z.enum(['ok', 'degraded', 'unavailable']);

export const dependencyStatusSchema = z.enum(['up', 'down', 'unavailable', 'disabled']);

export const dependencyCheckSchema = z.object({
  status: dependencyStatusSchema,
  required: z.boolean(),
  latencyMs: z.number().nonnegative(),
  version: z.string().optional(),
  message: z.string().optional(),
  model: z.string().optional(),
  modelState: z
    .enum(['ai_disabled', 'ollama_unavailable', 'model_missing', 'model_ready'])
    .optional(),
});

export const livenessResponseSchema = z.object({
  service: z.string().min(1),
  status: z.literal('ok'),
  environment: z.string().min(1),
  timestamp: z.string().datetime(),
  uptimeSeconds: z.number().nonnegative(),
});

export const readinessDependenciesSchema = z.object({
  postgresql: dependencyCheckSchema,
  pgvector: dependencyCheckSchema,
  redis: dependencyCheckSchema,
  aiService: dependencyCheckSchema,
});

export const readinessResponseSchema = z.object({
  service: z.string().min(1),
  status: overallHealthStatusSchema,
  environment: z.string().min(1),
  timestamp: z.string().datetime(),
  uptimeSeconds: z.number().nonnegative(),
  dependencies: readinessDependenciesSchema,
});

export const apiErrorResponseSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z
      .array(
        z.object({
          field: z.string().optional(),
          message: z.string().min(1),
        }),
      )
      .optional(),
    requestId: z.string().optional(),
  }),
});

export const envBooleanSchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((value) => value === true || value === 'true' || value === '1');

export const envPortSchema = z.coerce.number().int().min(1).max(65535);
