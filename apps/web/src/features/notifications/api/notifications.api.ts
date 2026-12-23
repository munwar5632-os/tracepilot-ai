import { apiRequest } from '@/lib/api/client';
import type { ApiSuccess } from '@/types/domain';

export type NotificationType =
  | 'INCIDENT_CREATED'
  | 'INCIDENT_SEVERITY_CHANGED'
  | 'INCIDENT_RESOLVED'
  | 'INVESTIGATION_COMPLETED'
  | 'INVESTIGATION_FAILED';

export type NotificationSeverity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface NotificationDto {
  id: string;
  userId: string;
  workspaceId: string;
  projectId: string | null;
  environmentId: string | null;
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  message: string;
  linkUrl: string | null;
  resourceType: string;
  resourceId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPreferencesDto {
  userId: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  minSeverity: NotificationSeverity;
  notifyIncidentCreated: boolean;
  notifyIncidentSeverityChange: boolean;
  notifyIncidentResolved: boolean;
  notifyInvestigationCompleted: boolean;
  notifyInvestigationFailed: boolean;
  updatedAt: string | null;
}

export const notificationsApi = {
  list(
    options: { limit?: number; offset?: number; unreadOnly?: boolean; workspaceId?: string } = {},
    signal?: AbortSignal,
  ) {
    const sp = new URLSearchParams();
    if (options.limit !== undefined) sp.set('limit', String(options.limit));
    if (options.offset !== undefined) sp.set('offset', String(options.offset));
    if (options.unreadOnly) sp.set('unreadOnly', 'true');
    if (options.workspaceId) sp.set('workspaceId', options.workspaceId);
    const qs = sp.toString();
    return apiRequest<ApiSuccess<{ items: NotificationDto[]; total: number; unreadCount: number }>>(
      `/api/v1/notifications${qs ? `?${qs}` : ''}`,
      { method: 'GET', auth: true, signal },
    );
  },

  markRead(notificationId: string) {
    return apiRequest<ApiSuccess<{ notification: NotificationDto }>>(
      `/api/v1/notifications/${notificationId}/read`,
      { method: 'POST', auth: true },
    );
  },

  markAllRead(workspaceId?: string) {
    return apiRequest<ApiSuccess<{ updatedCount: number }>>('/api/v1/notifications/mark-all-read', {
      method: 'POST',
      auth: true,
      body: workspaceId ? { workspaceId } : {},
    });
  },

  getPreferences(signal?: AbortSignal) {
    return apiRequest<ApiSuccess<{ preferences: NotificationPreferencesDto }>>(
      '/api/v1/notifications/preferences',
      { method: 'GET', auth: true, signal },
    );
  },

  updatePreferences(body: Partial<Omit<NotificationPreferencesDto, 'userId' | 'updatedAt'>>) {
    return apiRequest<ApiSuccess<{ preferences: NotificationPreferencesDto }>>(
      '/api/v1/notifications/preferences',
      { method: 'PATCH', auth: true, body },
    );
  },
};
