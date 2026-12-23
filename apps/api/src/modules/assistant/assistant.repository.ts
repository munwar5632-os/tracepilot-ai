import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AssistantScope } from './assistant.validation.js';

export function createAssistantRepository(prisma: PrismaClient) {
  return {
    async findEnvironment(scope: AssistantScope) {
      return prisma.environment.findFirst({
        where: {
          id: scope.environmentId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          project: { archivedAt: null },
          workspace: { archivedAt: null },
        },
        select: { id: true, name: true, project: { select: { name: true } } },
      });
    },

    async findIncidentInScope(scope: AssistantScope, incidentId: string) {
      return prisma.incident.findFirst({
        where: {
          id: incidentId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
        },
        select: { id: true, title: true, status: true, severity: true },
      });
    },

    async createConversation(data: {
      scope: AssistantScope;
      createdByUserId: string;
      title: string;
      incidentId?: string;
    }) {
      return prisma.assistantConversation.create({
        data: {
          workspaceId: data.scope.workspaceId,
          projectId: data.scope.projectId,
          environmentId: data.scope.environmentId,
          createdByUserId: data.createdByUserId,
          incidentId: data.incidentId ?? null,
          title: data.title,
        },
        include: {
          _count: { select: { messages: true } },
        },
      });
    },

    async listConversations(
      scope: AssistantScope,
      options: { limit: number; incidentId?: string; includeArchived?: boolean },
    ) {
      return prisma.assistantConversation.findMany({
        where: {
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          ...(options.includeArchived ? {} : { archivedAt: null }),
          ...(options.incidentId ? { incidentId: options.incidentId } : {}),
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: options.limit,
        include: {
          _count: { select: { messages: true } },
        },
      });
    },

    async findConversationById(scope: AssistantScope, conversationId: string) {
      return prisma.assistantConversation.findFirst({
        where: {
          id: conversationId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
        },
        include: {
          messages: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: 100,
          },
          _count: { select: { messages: true } },
        },
      });
    },

    async renameConversation(scope: AssistantScope, conversationId: string, title: string) {
      return prisma.assistantConversation.updateMany({
        where: {
          id: conversationId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          archivedAt: null,
        },
        data: { title },
      });
    },

    async archiveConversation(scope: AssistantScope, conversationId: string) {
      return prisma.assistantConversation.updateMany({
        where: {
          id: conversationId,
          workspaceId: scope.workspaceId,
          projectId: scope.projectId,
          environmentId: scope.environmentId,
          archivedAt: null,
        },
        data: { archivedAt: new Date() },
      });
    },

    async listRecentMessages(conversationId: string, limit: number) {
      const rows = await prisma.assistantMessage.findMany({
        where: { conversationId, status: 'COMPLETED' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        select: { role: true, content: true },
      });
      return rows.reverse();
    },

    async createMessage(data: {
      conversationId: string;
      role: 'USER' | 'ASSISTANT';
      status: 'COMPLETED' | 'FAILED' | 'CANCELLED';
      content: string;
      citations?: object[];
      toolSummaries?: object[];
      intent?: string | null;
      modelName?: string | null;
      promptTokens?: number | null;
      outputTokens?: number | null;
      durationMs?: number | null;
      errorCode?: string | null;
      errorMessage?: string | null;
    }) {
      const msg = await prisma.assistantMessage.create({
        data: {
          conversationId: data.conversationId,
          role: data.role,
          status: data.status,
          content: data.content,
          citations: (data.citations ?? []) as object,
          toolSummaries: (data.toolSummaries ?? []) as object,
          intent: data.intent ?? null,
          modelName: data.modelName ?? null,
          promptTokens: data.promptTokens ?? null,
          outputTokens: data.outputTokens ?? null,
          durationMs: data.durationMs ?? null,
          errorCode: data.errorCode ?? null,
          errorMessage: data.errorMessage ?? null,
        },
      });
      await prisma.assistantConversation.update({
        where: { id: data.conversationId },
        data: { updatedAt: new Date() },
      });
      return msg;
    },
  };
}

export type AssistantRepository = ReturnType<typeof createAssistantRepository>;
