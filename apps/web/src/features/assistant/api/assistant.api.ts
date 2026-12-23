import { apiRequest } from '@/lib/api/client';
import type { ApiSuccess } from '@/types/domain';

export interface AssistantScope {
  workspaceId: string;
  projectId: string;
  environmentId: string;
}

export type CitationType =
  'SERVICE' | 'HEALTH' | 'LOG' | 'METRIC' | 'INCIDENT' | 'INVESTIGATION' | 'KNOWLEDGE';

export interface AssistantCitation {
  id: string;
  type: CitationType;
  label: string;
  refId?: string;
}

export interface AssistantToolSummary {
  tool: string;
  status: 'OK' | 'ERROR' | 'TIMEOUT';
  durationMs: number;
  resultChars: number;
  errorCode?: string | null;
}

export interface AssistantMessageDto {
  id: string;
  conversationId: string;
  role: 'USER' | 'ASSISTANT';
  status: 'COMPLETED' | 'FAILED' | 'CANCELLED';
  content: string;
  citations: AssistantCitation[];
  toolSummaries: AssistantToolSummary[];
  intent: string | null;
  modelName: string | null;
  promptTokens: number | null;
  outputTokens: number | null;
  durationMs: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface AssistantConversationSummaryDto {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  incidentId: string | null;
  title: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  _count: { messages: number };
}

export interface AssistantConversationDetailDto extends AssistantConversationSummaryDto {
  messages: AssistantMessageDto[];
}

function baseUrl(scope: AssistantScope): string {
  return `/api/v1/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}/assistant/conversations`;
}

export const assistantApi = {
  listConversations(scope: AssistantScope, incidentId?: string, signal?: AbortSignal) {
    const qs = incidentId ? `?incidentId=${encodeURIComponent(incidentId)}` : '';
    return apiRequest<ApiSuccess<{ conversations: AssistantConversationSummaryDto[] }>>(
      `${baseUrl(scope)}${qs}`,
      { method: 'GET', auth: true, signal },
    );
  },

  createConversation(scope: AssistantScope, body: { title?: string; incidentId?: string }) {
    return apiRequest<ApiSuccess<{ conversation: AssistantConversationSummaryDto }>>(
      baseUrl(scope),
      { method: 'POST', auth: true, body },
    );
  },

  getConversation(scope: AssistantScope, conversationId: string, signal?: AbortSignal) {
    return apiRequest<ApiSuccess<{ conversation: AssistantConversationDetailDto }>>(
      `${baseUrl(scope)}/${conversationId}`,
      { method: 'GET', auth: true, signal },
    );
  },

  renameConversation(scope: AssistantScope, conversationId: string, title: string) {
    return apiRequest<ApiSuccess<{ conversation: AssistantConversationDetailDto }>>(
      `${baseUrl(scope)}/${conversationId}`,
      { method: 'PATCH', auth: true, body: { title } },
    );
  },

  archiveConversation(scope: AssistantScope, conversationId: string) {
    return apiRequest<ApiSuccess<{ archived: boolean; id: string }>>(
      `${baseUrl(scope)}/${conversationId}`,
      { method: 'DELETE', auth: true },
    );
  },

  sendMessage(
    scope: AssistantScope,
    conversationId: string,
    content: string,
    signal?: AbortSignal,
  ) {
    return apiRequest<
      ApiSuccess<{
        userMessage: AssistantMessageDto;
        assistantMessage: AssistantMessageDto;
        followUpSuggestions: string[];
      }>
    >(`${baseUrl(scope)}/${conversationId}/messages`, {
      method: 'POST',
      auth: true,
      body: { content },
      signal,
    });
  },

  cancelMessage(scope: AssistantScope, conversationId: string) {
    return apiRequest<ApiSuccess<{ cancelled: boolean }>>(
      `${baseUrl(scope)}/${conversationId}/cancel`,
      { method: 'POST', auth: true },
    );
  },
};
