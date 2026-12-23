import { z } from 'zod';

const isoDateString = z
  .string()
  .datetime({ offset: true })
  .transform((val) => new Date(val));

export const mcpScopeHeadersSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
});

export const mcpListServicesSchema = z
  .object({
    limit: z.number().int().min(1).max(50).default(25),
    status: z.enum(['UNKNOWN', 'HEALTHY', 'DEGRADED', 'DOWN', 'PAUSED']).optional(),
    search: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const mcpHealthHistorySchema = z
  .object({
    serviceId: z.string().uuid(),
    from: isoDateString.optional(),
    to: isoDateString.optional(),
    outcome: z.enum(['SUCCESS', 'FAILURE']).optional(),
    limit: z.number().int().min(1).max(30).default(15),
  })
  .strict();

export const mcpSearchLogsSchema = z
  .object({
    serviceId: z.string().uuid().optional(),
    levels: z
      .array(z.enum(['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL']))
      .max(6)
      .optional(),
    search: z.string().trim().min(1).max(160).optional(),
    requestId: z.string().trim().min(1).max(128).optional(),
    from: isoDateString.optional(),
    to: isoDateString.optional(),
    limit: z.number().int().min(1).max(30).default(15),
  })
  .strict();

export const mcpGetMetricsSchema = z
  .object({
    serviceId: z.string().uuid().optional(),
    instanceId: z.string().trim().min(1).max(128).optional(),
    from: isoDateString.optional(),
    to: isoDateString.optional(),
    limit: z.number().int().min(1).max(30).default(15),
  })
  .strict();

export const mcpIncidentDetailsSchema = z
  .object({
    incidentId: z.string().uuid(),
  })
  .strict();

export const mcpListInvestigationsSchema = z
  .object({
    incidentId: z.string().uuid(),
    limit: z.number().int().min(1).max(10).default(5),
  })
  .strict();

export const mcpSearchKnowledgeSchema = z
  .object({
    query: z.string().trim().min(2).max(240),
    serviceId: z.string().uuid().optional(),
    mode: z.enum(['hybrid', 'semantic', 'keyword']).default('hybrid'),
    limit: z.number().int().min(1).max(5).default(3),
  })
  .strict();

export type McpScopeHeaders = z.infer<typeof mcpScopeHeadersSchema>;
