import { apiRequest } from '@/lib/api/client';
import { buildQueryString } from '@/lib/api/query-string';
import type { ApiSuccess, CursorPage, ProjectDto } from '@/types/domain';

export interface ListProjectsParams {
  limit?: number;
  cursor?: string | null;
  search?: string;
  sort?: 'createdAt' | 'name';
  order?: 'asc' | 'desc';
  signal?: AbortSignal;
}

export const projectsApi = {
  list(workspaceId: string, params: ListProjectsParams = {}) {
    const qs = buildQueryString({
      limit: params.limit ?? 20,
      cursor: params.cursor ?? undefined,
      search: params.search?.trim() || undefined,
      sort: params.sort,
      order: params.order,
    });
    return apiRequest<CursorPage<ProjectDto>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects${qs}`,
      {
        method: 'GET',
        auth: true,
        signal: params.signal,
      },
    );
  },

  getById(workspaceId: string, projectId: string, signal?: AbortSignal) {
    return apiRequest<ApiSuccess<{ project: ProjectDto }>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}`,
      {
        method: 'GET',
        auth: true,
        signal,
      },
    );
  },

  create(
    workspaceId: string,
    payload: { name: string; slug?: string; description?: string | null },
  ) {
    return apiRequest<ApiSuccess<{ project: ProjectDto }>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects`,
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
    payload: { name?: string; description?: string | null },
  ) {
    return apiRequest<ApiSuccess<{ project: ProjectDto }>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}`,
      {
        method: 'PATCH',
        auth: true,
        body: payload,
      },
    );
  },

  archive(workspaceId: string, projectId: string) {
    return apiRequest<{ success: true; message: string; requestId?: string }>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/archive`,
      {
        method: 'POST',
        auth: true,
      },
    );
  },
};
