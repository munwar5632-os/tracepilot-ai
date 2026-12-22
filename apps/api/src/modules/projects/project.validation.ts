import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const projectParamsSchema = z.object({
  workspaceId: z.string().uuid('Workspace ID must be a valid UUID.'),
  projectId: z.string().uuid('Project ID must be a valid UUID.'),
});

export const listProjectsQuerySchema = paginationQuerySchema.extend({
  sort: z.enum(['createdAt', 'name']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Slug must be at least 2 characters.')
  .max(80, 'Slug must be at most 80 characters.')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase kebab-case.');

export const createProjectBodySchema = z
  .object({
    name: z
      .string({ required_error: 'Project name is required.' })
      .trim()
      .min(2, 'Project name must be at least 2 characters.')
      .max(120, 'Project name must be at most 120 characters.'),
    slug: slugSchema.optional(),
    description: z
      .string()
      .trim()
      .max(1000, 'Description must be at most 1000 characters.')
      .nullable()
      .optional(),
  })
  .strict();

export const updateProjectBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Project name must be at least 2 characters.')
      .max(120, 'Project name must be at most 120 characters.')
      .optional(),
    description: z
      .string()
      .trim()
      .max(1000, 'Description must be at most 1000 characters.')
      .nullable()
      .optional(),
  })
  .strict()
  .refine((data) => data.name !== undefined || data.description !== undefined, {
    message: 'At least one field must be provided to update.',
  });

export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;
export type CreateProjectBody = z.infer<typeof createProjectBodySchema>;
export type UpdateProjectBody = z.infer<typeof updateProjectBodySchema>;
