import { z } from 'zod';

export const workspaceRoleEnum = z.enum(['ADMIN', 'DEVELOPER', 'VIEWER']);

export const addMemberSchema = z.object({
  email: z
    .string()
    .trim()
    .min(3, 'Email address is required.')
    .max(254, 'Email address must be at most 254 characters.')
    .email('Please enter a valid email address.'),
  role: workspaceRoleEnum,
});

export type AddMemberValues = z.infer<typeof addMemberSchema>;

export const updateMemberRoleSchema = z.object({
  role: workspaceRoleEnum,
});

export type UpdateMemberRoleValues = z.infer<typeof updateMemberRoleSchema>;
