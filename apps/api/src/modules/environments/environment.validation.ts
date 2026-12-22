import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const environmentTypeSchema = z.enum(['DEVELOPMENT', 'STAGING', 'PRODUCTION', 'CUSTOM']);

export const environmentParamsSchema = z.object({
  workspaceId: z.string().uuid('Workspace ID must be a valid UUID.'),
  projectId: z.string().uuid('Project ID must be a valid UUID.'),
  environmentId: z.string().uuid('Environment ID must be a valid UUID.'),
});

export const listEnvironmentsQuerySchema = paginationQuerySchema.extend({
  type: environmentTypeSchema.optional(),
});

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Slug must be at least 2 characters.')
  .max(60, 'Slug must be at most 60 characters.')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase kebab-case.');

export const createEnvironmentBodySchema = z
  .object({
    name: z
      .string({ required_error: 'Environment name is required.' })
      .trim()
      .min(2, 'Environment name must be at least 2 characters.')
      .max(80, 'Environment name must be at most 80 characters.'),
    slug: slugSchema.optional(),
    type: environmentTypeSchema.default('CUSTOM'),
  })
  .strict();

export const updateEnvironmentBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Environment name must be at least 2 characters.')
      .max(80, 'Environment name must be at most 80 characters.')
      .optional(),
    type: environmentTypeSchema.optional(),
  })
  .strict()
  .refine((data) => data.name !== undefined || data.type !== undefined, {
    message: 'At least one field must be provided to update.',
  });

export type ListEnvironmentsQuery = z.infer<typeof listEnvironmentsQuerySchema>;
export type CreateEnvironmentBody = z.infer<typeof createEnvironmentBodySchema>;
export type UpdateEnvironmentBody = z.infer<typeof updateEnvironmentBodySchema>;
