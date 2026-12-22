import { z } from 'zod';

export const projectFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Project name must be at least 2 characters.')
    .max(120, 'Project name must be at most 120 characters.'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .refine(
      (val) =>
        val === '' ||
        (val.length >= 2 && val.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(val)),
      'Slug must be 2–80 characters in lowercase kebab-case (e.g., ai-support-desk).',
    )
    .optional(),
  description: z
    .string()
    .trim()
    .max(1000, 'Description must be at most 1,000 characters.')
    .optional(),
});

export type ProjectFormValues = z.infer<typeof projectFormSchema>;

export const updateProjectFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Project name must be at least 2 characters.')
    .max(120, 'Project name must be at most 120 characters.'),
  description: z
    .string()
    .trim()
    .max(1000, 'Description must be at most 1,000 characters.')
    .optional(),
});

export type UpdateProjectFormValues = z.infer<typeof updateProjectFormSchema>;
