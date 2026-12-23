import { z } from 'zod';

export const notificationSeveritySchema = z.enum(['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

export const listNotificationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(5000).default(0),
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  workspaceId: z.string().uuid().optional(),
});

export const notificationIdParamsSchema = z.object({
  notificationId: z.string().uuid(),
});

export const updateNotificationPreferencesBodySchema = z
  .object({
    inAppEnabled: z.boolean().optional(),
    emailEnabled: z.boolean().optional(),
    minSeverity: notificationSeveritySchema.optional(),
    notifyIncidentCreated: z.boolean().optional(),
    notifyIncidentSeverityChange: z.boolean().optional(),
    notifyIncidentResolved: z.boolean().optional(),
    notifyInvestigationCompleted: z.boolean().optional(),
    notifyInvestigationFailed: z.boolean().optional(),
  })
  .strict();

export type NotificationSeverityValue = z.infer<typeof notificationSeveritySchema>;
export type UpdateNotificationPreferencesInput = z.infer<
  typeof updateNotificationPreferencesBodySchema
>;
