import { z } from 'zod';

export const smokeJobPayloadSchema = z.object({
  message: z.string().min(1).max(200),
  requestedAt: z.string().datetime(),
  correlationId: z.string().min(1).max(128),
});

export type SmokeJobPayload = z.infer<typeof smokeJobPayloadSchema>;

export interface SmokeJobResult {
  processedBy: 'tracepilot-worker';
  correlationId: string;
  echo: string;
  processedAt: string;
}

export const SMOKE_JOB_NAME = 'smoke-ping';

export const SMOKE_DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: {
    type: 'exponential' as const,
    delay: 500,
  },
  removeOnComplete: { age: 3600, count: 50 },
  removeOnFail: { age: 86400, count: 50 },
};
