import crypto from 'node:crypto';
import type {
  NotificationSeverity,
  NotificationType,
  PrismaClient,
} from '../../generated/prisma/client.js';
import { NotFoundError } from '../../lib/errors.js';
import type { AuditService } from '../audit/audit.service.js';
import { sanitizeEvidenceText } from '../investigations/evidence-builder.js';
import type { EmailQueueProducer } from './email-queue.producer.js';
import { createNotificationRepository } from './notification.repository.js';
import type { UpdateNotificationPreferencesInput } from './notification.validation.js';

const SEVERITY_RANK: Record<NotificationSeverity, number> = {
  INFO: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const DEFAULT_PREFERENCES = {
  inAppEnabled: true,
  emailEnabled: true,
  minSeverity: 'MEDIUM' as NotificationSeverity,
  notifyIncidentCreated: true,
  notifyIncidentSeverityChange: true,
  notifyIncidentResolved: true,
  notifyInvestigationCompleted: true,
  notifyInvestigationFailed: true,
};

export interface FanOutNotificationInput {
  workspaceId: string;
  projectId?: string | null;
  environmentId?: string | null;
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  message: string;
  linkUrl?: string | null;
  resourceType: string;
  resourceId?: string | null;
  dedupeKey: string;
  targetUserIds?: string[];
  correlationId?: string;
}

function isTypeEnabled(prefs: typeof DEFAULT_PREFERENCES, type: NotificationType): boolean {
  switch (type) {
    case 'INCIDENT_CREATED':
      return prefs.notifyIncidentCreated;
    case 'INCIDENT_SEVERITY_CHANGED':
      return prefs.notifyIncidentSeverityChange;
    case 'INCIDENT_RESOLVED':
      return prefs.notifyIncidentResolved;
    case 'INVESTIGATION_COMPLETED':
      return prefs.notifyInvestigationCompleted;
    case 'INVESTIGATION_FAILED':
      return prefs.notifyInvestigationFailed;
    default:
      return true;
  }
}

export function createNotificationService(deps: {
  prisma: PrismaClient;
  auditService: AuditService;
  emailQueueProducer?: EmailQueueProducer;
  onRealtimeEvent?: (event: {
    workspaceId: string;
    userId: string;
    notificationId: string;
    type: NotificationType;
  }) => void;
}) {
  const { prisma, auditService, emailQueueProducer, onRealtimeEvent } = deps;
  const repo = createNotificationRepository(prisma);

  return {
    async listForUser(
      userId: string,
      options: { limit: number; offset: number; unreadOnly?: boolean; workspaceId?: string },
    ) {
      return repo.listForUser(userId, options);
    },

    async markRead(userId: string, notificationId: string) {
      const existing = await repo.findByIdForUser(userId, notificationId);
      if (!existing) throw new NotFoundError('Notification not found');
      await repo.markRead(userId, notificationId);
      return repo.findByIdForUser(userId, notificationId);
    },

    async markAllRead(userId: string, workspaceId?: string) {
      const res = await repo.markAllRead(userId, workspaceId);
      return { updatedCount: res.count };
    },

    async getPreferences(userId: string) {
      const saved = await repo.getPreferences(userId);
      return saved ?? { userId, ...DEFAULT_PREFERENCES, updatedAt: null };
    },

    async updatePreferences(
      userId: string,
      input: UpdateNotificationPreferencesInput,
      workspaceId?: string,
      correlationId?: string,
    ) {
      const updated = await repo.upsertPreferences(userId, input);
      if (workspaceId) {
        await auditService
          .record(prisma, {
            workspaceId,
            actorUserId: userId,
            action: 'NOTIFICATION_PREFERENCES_UPDATED',
            resourceType: 'USER_NOTIFICATION_PREFERENCE',
            resourceId: updated.id,
            correlationId,
          })
          .catch(() => undefined);
      }
      return updated;
    },

    /**
     * Non-blocking fan-out respecting preferences, dedupeKey uniqueness, and transactional email outbox.
     */
    async notify(input: FanOutNotificationInput): Promise<{ created: number; emailed: number }> {
      const recipientIds =
        input.targetUserIds && input.targetUserIds.length > 0
          ? [...new Set(input.targetUserIds)]
          : await repo.listWorkspaceMemberIds(input.workspaceId);

      const safeTitle = sanitizeEvidenceText(input.title, 180);
      const safeMessage = sanitizeEvidenceText(input.message, 500);
      const correlationId = input.correlationId ?? crypto.randomUUID();

      let created = 0;
      let emailed = 0;

      for (const userId of recipientIds) {
        const storedPrefs = await repo.getPreferences(userId);
        const prefs = storedPrefs ?? DEFAULT_PREFERENCES;

        if (!isTypeEnabled(prefs, input.type)) continue;
        if (SEVERITY_RANK[input.severity] < SEVERITY_RANK[prefs.minSeverity]) continue;
        if (!prefs.inAppEnabled && !prefs.emailEnabled) continue;

        let deliveryId: string | null = null;
        const shouldEmail = Boolean(prefs.emailEnabled && emailQueueProducer);

        // Pre-create notification row with dedupeKey first to prevent duplicate email flooding.
        const notifRes = await repo.createIfNotExists({
          userId,
          workspaceId: input.workspaceId,
          projectId: input.projectId,
          environmentId: input.environmentId,
          type: input.type,
          severity: input.severity,
          title: safeTitle,
          message: safeMessage,
          linkUrl: input.linkUrl,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          dedupeKey: input.dedupeKey,
          emailDeliveryId: null,
        });

        if (!notifRes.created || !notifRes.row) continue;
        created += 1;

        if (shouldEmail && emailQueueProducer) {
          try {
            const delivery = await prisma.emailDelivery.create({
              data: {
                userId,
                type: 'ALERT_NOTIFICATION',
                status: 'PENDING',
                correlationId,
                expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
              },
            });
            deliveryId = delivery.id;
            await prisma.notification.update({
              where: { id: notifRes.row.id },
              data: { emailDeliveryId: deliveryId },
            });
            await emailQueueProducer.enqueue({
              deliveryId,
              type: 'ALERT_NOTIFICATION',
              correlationId,
            });
            emailed += 1;
            await auditService
              .record(prisma, {
                workspaceId: input.workspaceId,
                actorUserId: userId,
                action: 'NOTIFICATION_EMAIL_QUEUED',
                resourceType: 'EMAIL_DELIVERY',
                resourceId: deliveryId,
                correlationId,
                metadata: { notificationType: input.type, severity: input.severity },
              })
              .catch(() => undefined);
          } catch {
            // Email queue failures must never disrupt monitoring or in-app notifications.
          }
        }

        if (prefs.inAppEnabled) {
          onRealtimeEvent?.({
            workspaceId: input.workspaceId,
            userId,
            notificationId: notifRes.row.id,
            type: input.type,
          });
        }
      }

      return { created, emailed };
    },
  };
}

export type NotificationService = ReturnType<typeof createNotificationService>;
