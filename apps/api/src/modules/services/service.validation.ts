import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const serviceTypeSchema = z.enum(['HTTP_API', 'WEB_APPLICATION', 'HEALTH_ENDPOINT']);
export const httpMethodSchema = z.enum(['GET', 'HEAD']);
export const serviceStatusSchema = z.enum(['UNKNOWN', 'HEALTHY', 'DEGRADED', 'DOWN', 'PAUSED']);

export const serviceEnvironmentParamsSchema = z.object({
  workspaceId: z.string().uuid('Workspace ID must be a valid UUID.'),
  projectId: z.string().uuid('Project ID must be a valid UUID.'),
  environmentId: z.string().uuid('Environment ID must be a valid UUID.'),
});

export const serviceParamsSchema = serviceEnvironmentParamsSchema.extend({
  serviceId: z.string().uuid('Service ID must be a valid UUID.'),
});

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Slug must be at least 2 characters.')
  .max(80, 'Slug must be at most 80 characters.')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase kebab-case.');

export const listServicesQuerySchema = paginationQuerySchema.extend({
  status: serviceStatusSchema.optional(),
  serviceType: serviceTypeSchema.optional(),
});

export const createServiceBodySchema = z
  .object({
    name: z
      .string({ required_error: 'Service name is required.' })
      .trim()
      .min(2, 'Service name must be at least 2 characters.')
      .max(100, 'Service name must be at most 100 characters.'),
    slug: slugSchema.optional(),
    description: z
      .string()
      .trim()
      .max(500, 'Description must be at most 500 characters.')
      .nullable()
      .optional(),
    serviceType: serviceTypeSchema.default('HTTP_API'),
    targetUrl: z
      .string({ required_error: 'Target URL is required.' })
      .min(8, 'Target URL is required.')
      .max(512, 'Target URL must be at most 512 characters.'),
    httpMethod: httpMethodSchema.default('GET'),
    expectedStatusCode: z.number().int().min(100).max(599).default(200),
    checkIntervalSeconds: z.number().int().min(15).max(3600).default(30),
    timeoutMs: z.number().int().min(1000).max(10000).default(5000),
    failureThreshold: z.number().int().min(1).max(10).default(3),
    recoveryThreshold: z.number().int().min(1).max(10).default(2),
  })
  .strict()
  .refine((data) => data.timeoutMs < data.checkIntervalSeconds * 1000, {
    message: 'Timeout must be shorter than the check interval.',
    path: ['timeoutMs'],
  });

export const updateServiceBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Service name must be at least 2 characters.')
      .max(100, 'Service name must be at most 100 characters.')
      .optional(),
    description: z
      .string()
      .trim()
      .max(500, 'Description must be at most 500 characters.')
      .nullable()
      .optional(),
    serviceType: serviceTypeSchema.optional(),
    targetUrl: z.string().min(8).max(512).optional(),
    httpMethod: httpMethodSchema.optional(),
    expectedStatusCode: z.number().int().min(100).max(599).optional(),
    checkIntervalSeconds: z.number().int().min(15).max(3600).optional(),
    timeoutMs: z.number().int().min(1000).max(10000).optional(),
    failureThreshold: z.number().int().min(1).max(10).optional(),
    recoveryThreshold: z.number().int().min(1).max(10).optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided to update.',
  });

export type ListServicesQuery = z.infer<typeof listServicesQuerySchema>;
export type CreateServiceBody = z.infer<typeof createServiceBodySchema>;
export type UpdateServiceBody = z.infer<typeof updateServiceBodySchema>;
