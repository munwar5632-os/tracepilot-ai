import crypto from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import type { AuditService } from '../audit/audit.service.js';
import { sanitizeEvidenceText } from '../investigations/evidence-builder.js';
import { createAssistantRepository } from './assistant.repository.js';
import {
  fastApiAssistantResponseSchema,
  type AssistantScope,
  type FastApiAssistantResponse,
} from './assistant.validation.js';

export interface AssistantChatPayload {
  conversationId: string;
  question: string;
  history: Array<{ role: 'USER' | 'ASSISTANT'; content: string }>;
  incidentId?: string | null;
  incidentTitle?: string | null;
}

export type AssistantChatClientFn = (
  payload: AssistantChatPayload,
  scope: AssistantScope,
  requestId: string,
  signal: AbortSignal,
) => Promise<FastApiAssistantResponse>;

export function assistantClientError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

export function createDefaultAssistantClient(options: {
  baseUrl: string;
  internalApiKey: string;
  timeoutMs?: number;
}): AssistantChatClientFn {
  return async (payload, scope, requestId, externalSignal) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 240_000);
    const onExternalAbort = () => controller.abort();
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Request-Id': requestId,
        'X-Workspace-Id': scope.workspaceId,
        'X-Project-Id': scope.projectId,
        'X-Environment-Id': scope.environmentId,
      };
      if (options.internalApiKey) {
        headers['X-Internal-Service-Token'] = options.internalApiKey;
      }

      const res = await fetch(`${options.baseUrl.replace(/\/+$/, '')}/api/v1/assistant/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const body: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const errCode = (body as { error?: { code?: unknown } } | null)?.error?.code;
        const code =
          typeof errCode === 'string'
            ? errCode
            : res.status >= 500
              ? 'PROVIDER_UNAVAILABLE'
              : 'INVALID_MODEL_OUTPUT';
        throw assistantClientError(code, `AI assistant returned HTTP ${res.status} (${code})`);
      }

      const parsed = fastApiAssistantResponseSchema.safeParse(body);
      if (!parsed.success) {
        throw assistantClientError(
          'INVALID_MODEL_OUTPUT',
          'AI assistant response failed runtime validation',
        );
      }
      return parsed.data;
    } catch (err) {
      if (externalSignal.aborted) {
        throw assistantClientError('CANCELLED', 'Assistant request cancelled by user');
      }
      if (controller.signal.aborted) {
        throw assistantClientError('PROVIDER_TIMEOUT', 'Assistant request timed out');
      }
      if (err instanceof TypeError) {
        throw assistantClientError('PROVIDER_UNAVAILABLE', 'AI service is unavailable');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };
}

function deriveTitle(content: string): string {
  const cleaned = sanitizeEvidenceText(content, 72).replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New conversation';
  return cleaned.length > 68 ? `${cleaned.slice(0, 65)}...` : cleaned;
}

export function createAssistantService(deps: {
  prisma: PrismaClient;
  auditService: AuditService;
  chatClient: AssistantChatClientFn;
}) {
  const { prisma, auditService, chatClient } = deps;
  const repo = createAssistantRepository(prisma);
  const inFlight = new Map<string, AbortController>();

  return {
    async createConversation(
      scope: AssistantScope,
      actorUserId: string,
      input: { title?: string; incidentId?: string },
      correlationId?: string,
    ) {
      const envRow = await repo.findEnvironment(scope);
      if (!envRow) throw new NotFoundError('Environment not found');

      let incidentTitle: string | null = null;
      if (input.incidentId) {
        const inc = await repo.findIncidentInScope(scope, input.incidentId);
        if (!inc) throw new NotFoundError('Incident not found');
        incidentTitle = inc.title;
      }

      const title = input.title
        ? sanitizeEvidenceText(input.title, 120)
        : incidentTitle
          ? `Incident: ${sanitizeEvidenceText(incidentTitle, 100)}`
          : 'New conversation';

      const created = await repo.createConversation({
        scope,
        createdByUserId: actorUserId,
        title,
        incidentId: input.incidentId,
      });

      await auditService.record(prisma, {
        workspaceId: scope.workspaceId,
        actorUserId,
        action: 'ASSISTANT_CONVERSATION_CREATED',
        resourceType: 'ASSISTANT_CONVERSATION',
        resourceId: created.id,
        correlationId,
        metadata: {
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          ...(input.incidentId ? { incidentId: input.incidentId } : {}),
        },
      });

      return created;
    },

    async listConversations(
      scope: AssistantScope,
      options: { limit: number; incidentId?: string; includeArchived?: boolean },
    ) {
      const envRow = await repo.findEnvironment(scope);
      if (!envRow) throw new NotFoundError('Environment not found');
      return repo.listConversations(scope, options);
    },

    async getConversation(scope: AssistantScope, conversationId: string) {
      const conv = await repo.findConversationById(scope, conversationId);
      if (!conv) throw new NotFoundError('Conversation not found');
      return conv;
    },

    async renameConversation(scope: AssistantScope, conversationId: string, title: string) {
      const sanitized = sanitizeEvidenceText(title, 120);
      const result = await repo.renameConversation(scope, conversationId, sanitized);
      if (!result.count) throw new NotFoundError('Conversation not found');
      return repo.findConversationById(scope, conversationId);
    },

    async archiveConversation(
      scope: AssistantScope,
      conversationId: string,
      actorUserId: string,
      correlationId?: string,
    ) {
      const active = inFlight.get(conversationId);
      if (active) {
        active.abort();
        inFlight.delete(conversationId);
      }
      const result = await repo.archiveConversation(scope, conversationId);
      if (!result.count) throw new NotFoundError('Conversation not found');

      await auditService.record(prisma, {
        workspaceId: scope.workspaceId,
        actorUserId,
        action: 'ASSISTANT_CONVERSATION_ARCHIVED',
        resourceType: 'ASSISTANT_CONVERSATION',
        resourceId: conversationId,
        correlationId,
      });

      return { archived: true, id: conversationId };
    },

    cancelInFlight(scope: AssistantScope, conversationId: string) {
      const key = `${scope.workspaceId}:${conversationId}`;
      const controller = inFlight.get(key);
      if (!controller) return { cancelled: false };
      controller.abort();
      inFlight.delete(key);
      return { cancelled: true };
    },

    async sendMessage(
      scope: AssistantScope,
      conversationId: string,
      actorUserId: string,
      rawContent: string,
      correlationId?: string,
    ) {
      const conv = await repo.findConversationById(scope, conversationId);
      if (!conv || conv.archivedAt) throw new NotFoundError('Conversation not found');

      const lockKey = `${scope.workspaceId}:${conversationId}`;
      if (inFlight.has(lockKey)) {
        throw new ConflictError('A response is already being generated for this conversation');
      }

      const sanitizedQuestion = sanitizeEvidenceText(rawContent, 2000);
      const recentHistory = await repo.listRecentMessages(conversationId, 8);
      const userMessage = await repo.createMessage({
        conversationId,
        role: 'USER',
        status: 'COMPLETED',
        content: sanitizedQuestion,
      });

      // Auto-title fresh conversations from the first user prompt.
      if (conv.messages.length === 0 && conv.title === 'New conversation') {
        await repo.renameConversation(scope, conversationId, deriveTitle(sanitizedQuestion));
      }

      let incidentTitle: string | null = null;
      if (conv.incidentId) {
        const inc = await repo.findIncidentInScope(scope, conv.incidentId);
        incidentTitle = inc?.title ?? null;
      }

      const requestId = correlationId ?? crypto.randomUUID();
      const controller = new AbortController();
      inFlight.set(lockKey, controller);
      const startedAt = Date.now();

      try {
        const response = await chatClient(
          {
            conversationId,
            question: sanitizedQuestion,
            history: recentHistory.map((m) => ({
              role: m.role,
              content: sanitizeEvidenceText(m.content, 1600),
            })),
            incidentId: conv.incidentId,
            incidentTitle,
          },
          scope,
          requestId,
          controller.signal,
        );

        const assistantMessage = await repo.createMessage({
          conversationId,
          role: 'ASSISTANT',
          status: 'COMPLETED',
          content: sanitizeEvidenceText(response.answer, 8000),
          citations: response.citations,
          toolSummaries: response.toolSummaries,
          intent: response.intent,
          modelName: response.metadata.model,
          promptTokens: response.metadata.promptTokens ?? null,
          outputTokens: response.metadata.outputTokens ?? null,
          durationMs: response.metadata.durationMs,
        });

        await auditService.record(prisma, {
          workspaceId: scope.workspaceId,
          actorUserId,
          action: 'ASSISTANT_MESSAGE_COMPLETED',
          resourceType: 'ASSISTANT_CONVERSATION',
          resourceId: conversationId,
          correlationId: requestId,
          metadata: {
            intent: response.intent,
            durationMs: response.metadata.durationMs,
            toolCount: response.toolSummaries.length,
            citationCount: response.citations.length,
          },
        });

        return {
          userMessage,
          assistantMessage,
          followUpSuggestions: response.followUpSuggestions,
        };
      } catch (err) {
        const code =
          typeof (err as { code?: unknown }).code === 'string'
            ? (err as { code: string }).code
            : 'PROVIDER_UNAVAILABLE';
        const isCancelled = code === 'CANCELLED';
        const safeMsg = sanitizeEvidenceText(
          err instanceof Error ? err.message : 'Assistant request failed',
          480,
        );

        const assistantMessage = await repo.createMessage({
          conversationId,
          role: 'ASSISTANT',
          status: isCancelled ? 'CANCELLED' : 'FAILED',
          content: isCancelled
            ? 'Request was cancelled.'
            : 'Unable to generate a response right now. Core monitoring remains operational.',
          errorCode: code.slice(0, 64),
          errorMessage: safeMsg,
          durationMs: Date.now() - startedAt,
        });

        await auditService.record(prisma, {
          workspaceId: scope.workspaceId,
          actorUserId,
          action: 'ASSISTANT_MESSAGE_FAILED',
          resourceType: 'ASSISTANT_CONVERSATION',
          resourceId: conversationId,
          correlationId: requestId,
          metadata: { errorCode: code },
        });

        return {
          userMessage,
          assistantMessage,
          followUpSuggestions: [],
        };
      } finally {
        inFlight.delete(lockKey);
      }
    },
  };
}

export type AssistantService = ReturnType<typeof createAssistantService>;
