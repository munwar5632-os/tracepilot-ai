import { z } from 'zod';

export const investigationIncidentParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
  incidentId: z.string().uuid(),
});

export const investigationDetailParamsSchema = investigationIncidentParamsSchema.extend({
  investigationId: z.string().uuid(),
});

const confidence = z.enum(['LOW', 'MEDIUM', 'HIGH']);
const citations = z.array(z.string().regex(/^E\d{3}$/)).max(8);
const text = (max: number) => z.string().min(1).max(max);
const count = z.number().int().nonnegative();

export const analyzeResponseSchema = z
  .object({
    success: z.literal(true),
    result: z
      .object({
        summary: text(400),
        observed_facts: z
          .array(z.object({ statement: text(300), evidence_ids: citations.min(1) }).strict())
          .max(10),
        probable_causes: z
          .array(
            z
              .object({
                hypothesis: text(200),
                reasoning: text(400),
                confidence,
                evidence_ids: citations.min(1),
              })
              .strict(),
          )
          .max(5),
        alternative_explanations: z.array(z.string()).max(5),
        recommended_checks: z
          .array(
            z
              .object({
                action: text(240),
                reason: text(300),
                priority: confidence,
                evidence_ids: citations,
                runbook_ids: z
                  .array(z.string().regex(/^K\d{3}$/))
                  .max(3)
                  .optional(),
              })
              .strict(),
          )
          .max(6),
        missing_information: z.array(z.string()).max(8),
        insufficient_evidence: z.boolean(),
        limitations: z.array(z.string()).max(6),
      })
      .strict(),
    metadata: z
      .object({
        requestId: text(128),
        provider: text(32),
        model: text(80),
        promptVersion: text(32),
        evidenceContractVersion: text(32),
        durationMs: count,
        promptTokens: count.nullable(),
        outputTokens: count.nullable(),
        retries: count.max(1),
        evidenceCountUsed: count.max(40),
        evidenceTruncated: z.boolean(),
      })
      .strict(),
  })
  .strict();

export const investigationJobSchema = z.object({ investigationId: z.string().uuid() }).strict();

export const investigationHistoryQuerySchema = z.object({
  status: z.enum(['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']).optional(),
  serviceId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
