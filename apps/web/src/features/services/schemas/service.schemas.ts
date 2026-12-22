import { z } from 'zod';

export const serviceFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Service name must be at least 2 characters.')
      .max(100, 'Service name must be at most 100 characters.'),
    description: z
      .string()
      .trim()
      .max(500, 'Description must be at most 500 characters.')
      .optional(),
    serviceType: z.enum(['HTTP_API', 'WEB_APPLICATION', 'HEALTH_ENDPOINT']),
    targetUrl: z
      .string()
      .trim()
      .min(8, 'Approved endpoint URL is required.')
      .max(512, 'Target URL must be at most 512 characters.')
      .url('Enter a valid HTTP or HTTPS URL.'),
    httpMethod: z.enum(['GET', 'HEAD']),
    expectedStatusCode: z.coerce
      .number()
      .int('Must be an integer.')
      .min(100, 'Status code must be between 100 and 599.')
      .max(599, 'Status code must be between 100 and 599.'),
    checkIntervalSeconds: z.coerce
      .number()
      .int('Must be an integer.')
      .min(15, 'Minimum interval is 15 seconds.')
      .max(3600, 'Maximum interval is 3600 seconds.'),
    timeoutMs: z.coerce
      .number()
      .int('Must be an integer.')
      .min(1000, 'Minimum timeout is 1000 ms.')
      .max(10000, 'Maximum timeout is 10000 ms.'),
    failureThreshold: z.coerce.number().int().min(1).max(10),
    recoveryThreshold: z.coerce.number().int().min(1).max(10),
  })
  .refine((data) => data.timeoutMs < data.checkIntervalSeconds * 1000, {
    message: 'Timeout must be shorter than the check interval.',
    path: ['timeoutMs'],
  });

export type ServiceFormValues = z.infer<typeof serviceFormSchema>;
