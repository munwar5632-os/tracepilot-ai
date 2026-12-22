import { apiRequest } from '@/lib/api/client';
import { buildQueryString } from '@/lib/api/query-string';
import type { AuditLogDto, CursorPage } from '@/types/domain';

export interface ListAuditLogsParams {
  limit?: number;
  cursor?: string | null;
  action?: string;
  actorUserId?: string;
  resourceType?: string;
  resourceId?: string;
  from?: string;
  to?: string;
  signal?: AbortSignal;
}

export const auditApi = {
  listForWorkspace(workspaceId: string, params: ListAuditLogsParams = {}) {
    const qs = buildQueryString({
      limit: params.limit ?? 20,
      cursor: params.cursor ?? undefined,
      action: params.action,
      actorUserId: params.actorUserId,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      from: params.from,
      to: params.to,
    });
    return apiRequest<CursorPage<AuditLogDto>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/audit-logs${qs}`,
      {
        method: 'GET',
        auth: true,
        signal: params.signal,
      },
    );
  },
};
