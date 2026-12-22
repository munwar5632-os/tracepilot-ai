import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const workspaceRoleSchema = z.enum(['ADMIN', 'DEVELOPER', 'VIEWER']);

export const memberParamsSchema = z.object({
  workspaceId: z.string().uuid('Workspace ID must be a valid UUID.'),
  memberId: z.string().uuid('Member ID must be a valid UUID.'),
});

export const listMembersQuerySchema = paginationQuerySchema.extend({
  role: workspaceRoleSchema.optional(),
});

export const addMemberBodySchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required.' })
      .trim()
      .min(3, 'Email is required.')
      .max(254, 'Email must be at most 254 characters.')
      .email('Please provide a valid email address.'),
    role: workspaceRoleSchema,
  })
  .strict();

export const updateMemberRoleBodySchema = z
  .object({
    role: workspaceRoleSchema,
  })
  .strict();

export type ListMembersQuery = z.infer<typeof listMembersQuerySchema>;
export type AddMemberBody = z.infer<typeof addMemberBodySchema>;
export type UpdateMemberRoleBody = z.infer<typeof updateMemberRoleBodySchema>;
