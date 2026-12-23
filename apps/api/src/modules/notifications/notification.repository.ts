import type {
  NotificationSeverity,
  NotificationType,
  PrismaClient,
} from '../../generated/prisma/client.js';
import type { UpdateNotificationPreferencesInput } from './notification.validation.js';

export function createNotificationRepository(prisma: PrismaClient) {
  return {
    async listForUser(
      userId: string,
      options: { limit: number; offset: number; unreadOnly?: boolean; workspaceId?: string },
    ) {
      const where = {
        userId,
        ...(options.unreadOnly ? { readAt: null } : {}),
        ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
      };
      const [items, total, unreadCount] = await Promise.all([
        prisma.notification.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: options.offset,
          take: options.limit,
        }),
        prisma.notification.count({ where }),
        prisma.notification.count({
          where: {
            userId,
            readAt: null,
            ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
          },
        }),
      ]);
      return { items, total, unreadCount };
    },

    async markRead(userId: string, notificationId: string) {
      return prisma.notification.updateMany({
        where: { id: notificationId, userId, readAt: null },
        data: { readAt: new Date() },
      });
    },

    async findByIdForUser(userId: string, notificationId: string) {
      return prisma.notification.findFirst({
        where: { id: notificationId, userId },
      });
    },

    async markAllRead(userId: string, workspaceId?: string) {
      return prisma.notification.updateMany({
        where: {
          userId,
          readAt: null,
          ...(workspaceId ? { workspaceId } : {}),
        },
        data: { readAt: new Date() },
      });
    },

    async getPreferences(userId: string) {
      return prisma.userNotificationPreference.findUnique({ where: { userId } });
    },

    async upsertPreferences(userId: string, data: UpdateNotificationPreferencesInput) {
      return prisma.userNotificationPreference.upsert({
        where: { userId },
        create: {
          userId,
          inAppEnabled: data.inAppEnabled ?? true,
          emailEnabled: data.emailEnabled ?? true,
          minSeverity: data.minSeverity ?? 'MEDIUM',
          notifyIncidentCreated: data.notifyIncidentCreated ?? true,
          notifyIncidentSeverityChange: data.notifyIncidentSeverityChange ?? true,
          notifyIncidentResolved: data.notifyIncidentResolved ?? true,
          notifyInvestigationCompleted: data.notifyInvestigationCompleted ?? true,
          notifyInvestigationFailed: data.notifyInvestigationFailed ?? true,
        },
        update: {
          ...(data.inAppEnabled !== undefined ? { inAppEnabled: data.inAppEnabled } : {}),
          ...(data.emailEnabled !== undefined ? { emailEnabled: data.emailEnabled } : {}),
          ...(data.minSeverity !== undefined ? { minSeverity: data.minSeverity } : {}),
          ...(data.notifyIncidentCreated !== undefined
            ? { notifyIncidentCreated: data.notifyIncidentCreated }
            : {}),
          ...(data.notifyIncidentSeverityChange !== undefined
            ? { notifyIncidentSeverityChange: data.notifyIncidentSeverityChange }
            : {}),
          ...(data.notifyIncidentResolved !== undefined
            ? { notifyIncidentResolved: data.notifyIncidentResolved }
            : {}),
          ...(data.notifyInvestigationCompleted !== undefined
            ? { notifyInvestigationCompleted: data.notifyInvestigationCompleted }
            : {}),
          ...(data.notifyInvestigationFailed !== undefined
            ? { notifyInvestigationFailed: data.notifyInvestigationFailed }
            : {}),
        },
      });
    },

    async listWorkspaceMemberIds(workspaceId: string) {
      const rows = await prisma.workspaceMember.findMany({
        where: { workspaceId },
        select: { userId: true },
      });
      return rows.map((r) => r.userId);
    },

    async createIfNotExists(data: {
      userId: string;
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
      emailDeliveryId?: string | null;
    }) {
      const existing = await prisma.notification.findUnique({
        where: { userId_dedupeKey: { userId: data.userId, dedupeKey: data.dedupeKey } },
      });
      if (existing) return { created: false as const, row: existing };
      try {
        const row = await prisma.notification.create({
          data: {
            userId: data.userId,
            workspaceId: data.workspaceId,
            projectId: data.projectId ?? null,
            environmentId: data.environmentId ?? null,
            type: data.type,
            severity: data.severity,
            title: data.title.slice(0, 180),
            message: data.message.slice(0, 500),
            linkUrl: data.linkUrl ? data.linkUrl.slice(0, 512) : null,
            resourceType: data.resourceType.slice(0, 64),
            resourceId: data.resourceId ? data.resourceId.slice(0, 128) : null,
            dedupeKey: data.dedupeKey.slice(0, 180),
            emailDeliveryId: data.emailDeliveryId ?? null,
          },
        });
        return { created: true as const, row };
      } catch {
        // Unique constraint race under concurrent fan-out
        const raced = await prisma.notification.findUnique({
          where: { userId_dedupeKey: { userId: data.userId, dedupeKey: data.dedupeKey } },
        });
        return { created: false as const, row: raced };
      }
    },
  };
}

export type NotificationRepository = ReturnType<typeof createNotificationRepository>;
