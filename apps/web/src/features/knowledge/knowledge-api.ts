import type {
  KnowledgeSearchMode,
  KnowledgeSearchResponse,
  KnowledgeStatus,
} from '@tracepilot/shared-types';
import { apiRequest } from '@/lib/api/client';
import type { ApiSuccess } from '@/types/domain';

export interface KnowledgeDocument {
  id: string;
  title: string;
  description: string | null;
  category: string;
  tags: string[];
  projectId: string | null;
  serviceId: string | null;
  status: KnowledgeStatus;
  latestVersion: number;
  activeVersionId: string | null;
  failureCode: string | null;
  updatedAt: string;
  indexedAt: string | null;
}
export interface KnowledgeVersion {
  id: string;
  version: number;
  status: KnowledgeStatus;
  failureCode: string | null;
  createdAt: string;
  indexedAt: string | null;
}
export interface KnowledgeChunk {
  id: string;
  chunkIndex: number;
  heading: string | null;
  text: string;
  tokenCount: number;
}
const base = (workspaceId: string) => `/api/v1/workspaces/${workspaceId}/knowledge`;
export const knowledgeApi = {
  list: (ws: string, signal?: AbortSignal) =>
    apiRequest<ApiSuccess<KnowledgeDocument[]>>(`${base(ws)}/documents`, {
      auth: true,
      method: 'GET',
      signal,
    }),
  versions: (ws: string, doc: string, signal?: AbortSignal) =>
    apiRequest<ApiSuccess<KnowledgeVersion[]>>(`${base(ws)}/documents/${doc}/versions`, {
      auth: true,
      method: 'GET',
      signal,
    }),
  version: (ws: string, doc: string, version: string, signal?: AbortSignal) =>
    apiRequest<ApiSuccess<{ id: string; content: string }>>(
      `${base(ws)}/documents/${doc}/versions/${version}`,
      { auth: true, method: 'GET', signal },
    ),
  chunks: (ws: string, doc: string, version: string, signal?: AbortSignal) =>
    apiRequest<ApiSuccess<KnowledgeChunk[]>>(
      `${base(ws)}/documents/${doc}/versions/${version}/chunks`,
      { auth: true, method: 'GET', signal },
    ),
  create: (ws: string, body: unknown) =>
    apiRequest<ApiSuccess<KnowledgeDocument>>(`${base(ws)}/documents`, {
      auth: true,
      method: 'POST',
      body,
    }),
  update: (ws: string, doc: string, content: string) =>
    apiRequest<ApiSuccess<KnowledgeDocument>>(`${base(ws)}/documents/${doc}`, {
      auth: true,
      method: 'PUT',
      body: { content },
    }),
  action: (ws: string, doc: string, action: 'archive' | 'reindex') =>
    apiRequest<ApiSuccess<unknown>>(`${base(ws)}/documents/${doc}/${action}`, {
      auth: true,
      method: 'POST',
    }),
  search: (ws: string, query: string, mode: KnowledgeSearchMode, signal?: AbortSignal) =>
    apiRequest<ApiSuccess<KnowledgeSearchResponse>>(`${base(ws)}/search`, {
      auth: true,
      method: 'POST',
      body: { query, mode, limit: 10 },
      signal,
    }),
};
