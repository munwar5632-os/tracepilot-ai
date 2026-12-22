import { z } from 'zod';

export const workspaceNameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Workspace name must be at least 2 characters.')
    .max(100, 'Workspace name must be at most 100 characters.'),
});

export type WorkspaceNameValues = z.infer<typeof workspaceNameSchema>;
