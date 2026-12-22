import { z } from 'zod';
import { INCIDENT_RULE_TYPES } from './incident-rules.js';

export const INCIDENT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED'] as const;
export const INCIDENT_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

export const incidentEnvironmentParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
});

export const incidentParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
  incidentId: z.string().uuid(),
});

export const listIncidentsQuerySchema = z.object({
  status: z.enum(INCIDENT_STATUSES).optional(),
  severity: z.enum(INCIDENT_SEVERITIES).optional(),
  serviceId: z.string().uuid().optional(),
  ruleType: z.enum(INCIDENT_RULE_TYPES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const createManualIncidentBodySchema = z.object({
  serviceId: z.string().uuid(),
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(160),
  description: z.string().trim().max(2000).optional().nullable(),
  severity: z.enum(INCIDENT_SEVERITIES).default('MEDIUM'),
});

export const transitionIncidentBodySchema = z.object({
  expectedVersion: z.coerce.number().int().min(1).optional(),
  comment: z.string().trim().max(2000).optional().nullable(),
});

export const assignIncidentBodySchema = z.object({
  assignedToUserId: z.string().uuid().nullable(),
  expectedVersion: z.coerce.number().int().min(1).optional(),
});

export const changeSeverityBodySchema = z.object({
  severity: z.enum(INCIDENT_SEVERITIES),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  comment: z.string().trim().max(2000).optional().nullable(),
});

export const addIncidentCommentBodySchema = z.object({
  comment: z.string().trim().min(1, 'Comment cannot be empty').max(4000),
});

export const upsertIncidentRuleBodySchema = z.object({
  serviceId: z.string().uuid().nullable().optional().default(null),
  ruleType: z.enum(INCIDENT_RULE_TYPES),
  isEnabled: z.boolean(),
  severity: z.enum(INCIDENT_SEVERITIES),
  thresholdValue: z.number().finite().min(0).max(1_000_000),
  evaluationWindowSeconds: z.number().int().min(15).max(3600),
  minSampleSize: z.number().int().min(1).max(100_000),
  consecutiveTriggerWindows: z.number().int().min(1).max(20),
  consecutiveRecoveryWindows: z.number().int().min(1).max(20),
  cooldownSeconds: z.number().int().min(0).max(86_400),
});

export const getRulesQuerySchema = z.object({
  serviceId: z.string().uuid().optional(),
});
