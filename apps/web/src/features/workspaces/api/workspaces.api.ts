import { apiRequest } from '@/lib/api/client';
import { buildQueryString } from '@/lib/api/query-string';
import type { ApiSuccess, CursorPage, WorkspaceDetailDto, WorkspaceDto } from '@/types/domain';

export interface ListWorkspacesParams {
  limit?: number;
  cursor?: string | null;
  search?: string;
  sort?: 'createdAt' | 'name';
  order?: 'asc' | 'desc';
  signal?: AbortSignal;
}

export const workspacesApi = {
  list(params: ListWorkspacesParams = {}) {
    const qs = buildQueryString({
      limit: params.limit ?? 50,
      cursor: params.cursor ?? undefined,
      search: params.search?.trim() || undefined,
      sort: params.sort,
      order: params.order,
    });
    return apiRequest<CursorPage<WorkspaceDto>>(`/api/v1/workspaces${qs}`, {
      method: 'GET',
      auth: true,
      signal: params.signal,
    });
  },

  getById(workspaceId: string, signal?: AbortSignal) {
    return apiRequest<ApiSuccess<{ workspace: WorkspaceDetailDto }>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}`,
      {
        method: 'GET',
        auth: true,
        signal,
      },
    );
  },

  create(payload: { name: string }) {
    return apiRequest<ApiSuccess<{ workspace: WorkspaceDetailDto }>>('/api/v1/workspaces', {
      method: 'POST',
      auth: true,
      body: payload,
    });
  },

  update(workspaceId: string, payload: { name: string }) {
    return apiRequest<ApiSuccess<{ workspace: WorkspaceDetailDto }>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}`,
      {
        method: 'PATCH',
        auth: true,
        body: payload,
      },
    );
  },

  archive(workspaceId: string) {
    return apiRequest<{ success: true; message: string; requestId?: string }>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/archive`,
      {
        method: 'POST',
        auth: true,
      },
    );
  },
};
