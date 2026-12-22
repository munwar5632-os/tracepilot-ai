import { apiRequest } from '@/lib/api/client';
import { buildQueryString } from '@/lib/api/query-string';
import type { ApiSuccess, CursorPage, WorkspaceMemberDto, WorkspaceRole } from '@/types/domain';

export interface ListMembersParams {
  limit?: number;
  cursor?: string | null;
  search?: string;
  role?: WorkspaceRole;
  signal?: AbortSignal;
}

export const membersApi = {
  list(workspaceId: string, params: ListMembersParams = {}) {
    const qs = buildQueryString({
      limit: params.limit ?? 20,
      cursor: params.cursor ?? undefined,
      search: params.search?.trim() || undefined,
      role: params.role,
    });
    return apiRequest<CursorPage<WorkspaceMemberDto>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/members${qs}`,
      {
        method: 'GET',
        auth: true,
        signal: params.signal,
      },
    );
  },

  add(workspaceId: string, payload: { email: string; role: WorkspaceRole }) {
    return apiRequest<ApiSuccess<{ member: WorkspaceMemberDto }>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/members`,
      {
        method: 'POST',
        auth: true,
        body: payload,
      },
    );
  },

  updateRole(workspaceId: string, memberId: string, role: WorkspaceRole) {
    return apiRequest<ApiSuccess<{ member: WorkspaceMemberDto }>>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`,
      {
        method: 'PATCH',
        auth: true,
        body: { role },
      },
    );
  },

  remove(workspaceId: string, memberId: string) {
    return apiRequest<{ success: true; message: string; requestId?: string }>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`,
      {
        method: 'DELETE',
        auth: true,
      },
    );
  },
};
