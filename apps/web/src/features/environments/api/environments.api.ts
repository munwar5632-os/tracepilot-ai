import { apiRequest } from '@/lib/api/client';
import { buildQueryString } from '@/lib/api/query-string';
import type { ApiSuccess, CursorPage, EnvironmentDto, EnvironmentType } from '@/types/domain';

export interface ListEnvironmentsParams {
  limit?: number;
  cursor?: string | null;
  search?: string;
  type?: EnvironmentType;
  signal?: AbortSignal;
}

export const environmentsApi = {
  list(workspaceId: string, projectId: string, params: ListEnvironmentsParams = {}) {
    const qs = buildQueryString({
      limit: params.limit ?? 50,
      cursor: params.cursor ?? undefined,
      search: params.search?.trim() || undefined,
      type: params.type,
    });
    return apiRequest<CursorPage<EnvironmentDto>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/environments${qs}`,
      {
        method: 'GET',
        auth: true,
        signal: params.signal,
      },
    );
  },

  create(
    workspaceId: string,
    projectId: string,
    payload: { name: string; slug?: string; type: EnvironmentType },
  ) {
    return apiRequest<ApiSuccess<{ environment: EnvironmentDto }>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/environments`,
      {
        method: 'POST',
        auth: true,
        body: payload,
      },
    );
  },

  update(
    workspaceId: string,
    projectId: string,
    environmentId: string,
    payload: { name?: string; type?: EnvironmentType },
  ) {
    return apiRequest<ApiSuccess<{ environment: EnvironmentDto }>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/environments/${encodeURIComponent(environmentId)}`,
      {
        method: 'PATCH',
        auth: true,
        body: payload,
      },
    );
  },

  remove(workspaceId: string, projectId: string, environmentId: string) {
    return apiRequest<{ success: true; message: string; requestId?: string }>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/environments/${encodeURIComponent(environmentId)}`,
      {
        method: 'DELETE',
        auth: true,
      },
    );
  },
};
