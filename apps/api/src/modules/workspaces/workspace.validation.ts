import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const workspaceIdParamsSchema = z.object({
  workspaceId: z.string().uuid('Workspace ID must be a valid UUID.'),
});

export const listWorkspacesQuerySchema = paginationQuerySchema.extend({
  sort: z.enum(['createdAt', 'name']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

export const createWorkspaceBodySchema = z
  .object({
    name: z
      .string({ required_error: 'Workspace name is required.' })
      .trim()
      .min(2, 'Workspace name must be at least 2 characters.')
      .max(100, 'Workspace name must be at most 100 characters.'),
  })
  .strict();

export const updateWorkspaceBodySchema = z
  .object({
    name: z
      .string({ required_error: 'Workspace name is required.' })
      .trim()
      .min(2, 'Workspace name must be at least 2 characters.')
      .max(100, 'Workspace name must be at most 100 characters.'),
  })
  .strict();

export type ListWorkspacesQuery = z.infer<typeof listWorkspacesQuerySchema>;
export type CreateWorkspaceBody = z.infer<typeof createWorkspaceBodySchema>;
export type UpdateWorkspaceBody = z.infer<typeof updateWorkspaceBodySchema>;
