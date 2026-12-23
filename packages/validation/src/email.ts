import { z } from 'zod';

export const emailDeliveryTypeSchema = z.enum([
  'VERIFY_EMAIL',
  'RESET_PASSWORD',
  'PASSWORD_CHANGED',
  'ALERT_NOTIFICATION',
]);

export type EmailDeliveryType = z.infer<typeof emailDeliveryTypeSchema>;

/**
 * Minimal BullMQ email job payload.
 * Intentionally excludes raw tokens, passwords, and email bodies so no
 * sensitive credentials ever reside in Redis queue payloads.
 */
export const emailJobPayloadSchema = z.object({
  deliveryId: z.string().uuid(),
  type: emailDeliveryTypeSchema,
  correlationId: z.string().min(1).max(128),
});

export type EmailJobPayload = z.infer<typeof emailJobPayloadSchema>;
