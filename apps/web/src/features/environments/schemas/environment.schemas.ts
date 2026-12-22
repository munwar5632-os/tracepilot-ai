import { z } from 'zod';

export const environmentTypeEnum = z.enum(['DEVELOPMENT', 'STAGING', 'PRODUCTION', 'CUSTOM']);

export const createEnvironmentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Environment name must be at least 2 characters.')
    .max(80, 'Environment name must be at most 80 characters.'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .refine(
      (val) =>
        val === '' ||
        (val.length >= 2 && val.length <= 60 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(val)),
      'Slug must be 2–60 characters in lowercase kebab-case (e.g., staging-eu).',
    )
    .optional(),
  type: environmentTypeEnum,
});

export type CreateEnvironmentValues = z.infer<typeof createEnvironmentSchema>;

export const updateEnvironmentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Environment name must be at least 2 characters.')
    .max(80, 'Environment name must be at most 80 characters.'),
  type: environmentTypeEnum,
});

export type UpdateEnvironmentValues = z.infer<typeof updateEnvironmentSchema>;
