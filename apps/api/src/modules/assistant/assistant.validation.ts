import { z } from 'zod';

export const assistantEnvironmentParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
});

export const assistantConversationParamsSchema = assistantEnvironmentParamsSchema.extend({
  conversationId: z.string().uuid(),
});

export const createConversationBodySchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    incidentId: z.string().uuid().optional(),
  })
  .strict();

export const renameConversationBodySchema = z
  .object({
    title: z.string().trim().min(1).max(120),
  })
  .strict();

export const sendMessageBodySchema = z
  .object({
    content: z.string().trim().min(1).max(2000),
  })
  .strict();

export const listConversationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(30),
  incidentId: z.string().uuid().optional(),
  includeArchived: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const assistantCitationSchema = z
  .object({
    id: z.string().min(1).max(16),
    type: z.enum(['SERVICE', 'HEALTH', 'LOG', 'METRIC', 'INCIDENT', 'INVESTIGATION', 'KNOWLEDGE']),
    label: z.string().min(1).max(180),
    refId: z.string().max(128).optional(),
  })
  .strict();

export const assistantToolSummarySchema = z
  .object({
    tool: z.string().min(1).max(64),
    status: z.enum(['OK', 'ERROR', 'TIMEOUT']),
    durationMs: z.number().int().min(0),
    resultChars: z.number().int().min(0).default(0),
    errorCode: z.string().max(64).nullable().optional(),
  })
  .strict();

export const fastApiAssistantResponseSchema = z
  .object({
    success: z.literal(true),
    answer: z.string().min(1).max(8000),
    intent: z.string().min(1).max(48),
    insufficientEvidence: z.boolean().default(false),
    citations: z.array(assistantCitationSchema).max(20).default([]),
    toolSummaries: z.array(assistantToolSummarySchema).max(10).default([]),
    followUpSuggestions: z.array(z.string().max(160)).max(4).default([]),
    metadata: z
      .object({
        requestId: z.string().min(1).max(128),
        provider: z.string().min(1).max(64),
        model: z.string().min(1).max(128),
        workflowVersion: z.string().min(1).max(32),
        durationMs: z.number().int().min(0),
        promptTokens: z.number().int().min(0).nullable().optional(),
        outputTokens: z.number().int().min(0).nullable().optional(),
        retries: z.number().int().min(0).default(0),
      })
      .strict(),
  })
  .strict();

export type AssistantScope = z.infer<typeof assistantEnvironmentParamsSchema>;
export type AssistantCitation = z.infer<typeof assistantCitationSchema>;
export type AssistantToolSummary = z.infer<typeof assistantToolSummarySchema>;
export type FastApiAssistantResponse = z.infer<typeof fastApiAssistantResponseSchema>;
