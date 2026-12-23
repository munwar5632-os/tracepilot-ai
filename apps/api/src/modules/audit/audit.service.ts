import type { Prisma } from '../../generated/prisma/client.js';
import { ServiceUnavailableError } from '../../lib/errors.js';
import { isDatabaseUnavailableError } from '../../lib/prisma-errors.js';
import { buildCursorPage, decodeCursor } from '../../utils/pagination.js';
import type { DbClient } from '../users/user.repository.js';
import type { AuditRepository } from './audit.repository.js';
import type { ListWorkspaceAuditLogsQuery } from './audit.validation.js';

export const AUDIT_ACTIONS = {
  AUTH_REGISTERED: 'AUTH_REGISTERED',
  AUTH_LOGIN_SUCCEEDED: 'AUTH_LOGIN_SUCCEEDED',
  AUTH_LOGIN_FAILED: 'AUTH_LOGIN_FAILED',
  AUTH_SESSION_CREATED: 'AUTH_SESSION_CREATED',
  AUTH_TOKEN_REFRESHED: 'AUTH_TOKEN_REFRESHED',
  AUTH_REFRESH_REUSE_DETECTED: 'AUTH_REFRESH_REUSE_DETECTED',
  AUTH_LOGOUT: 'AUTH_LOGOUT',
  AUTH_LOGOUT_ALL: 'AUTH_LOGOUT_ALL',
  AUTH_SESSION_REVOKED: 'AUTH_SESSION_REVOKED',
  AUTH_EMAIL_VERIFICATION_REQUESTED: 'AUTH_EMAIL_VERIFICATION_REQUESTED',
  AUTH_EMAIL_VERIFIED: 'AUTH_EMAIL_VERIFIED',
  AUTH_VERIFICATION_RESENT: 'AUTH_VERIFICATION_RESENT',
  AUTH_PASSWORD_RESET_REQUESTED: 'AUTH_PASSWORD_RESET_REQUESTED',
  AUTH_PASSWORD_RESET_COMPLETED: 'AUTH_PASSWORD_RESET_COMPLETED',
  AUTH_PASSWORD_CHANGED_NOTIFICATION: 'AUTH_PASSWORD_CHANGED_NOTIFICATION',
  EMAIL_DELIVERY_FAILED: 'EMAIL_DELIVERY_FAILED',
  WORKSPACE_CREATED: 'WORKSPACE_CREATED',
  WORKSPACE_UPDATED: 'WORKSPACE_UPDATED',
  WORKSPACE_ARCHIVED: 'WORKSPACE_ARCHIVED',
  WORKSPACE_MEMBER_ADDED: 'WORKSPACE_MEMBER_ADDED',
  MEMBER_ADDED: 'MEMBER_ADDED',
  MEMBER_ROLE_CHANGED: 'MEMBER_ROLE_CHANGED',
  MEMBER_REMOVED: 'MEMBER_REMOVED',
  PROJECT_CREATED: 'PROJECT_CREATED',
  PROJECT_UPDATED: 'PROJECT_UPDATED',
  PROJECT_ARCHIVED: 'PROJECT_ARCHIVED',
  ENVIRONMENT_CREATED: 'ENVIRONMENT_CREATED',
  ENVIRONMENT_UPDATED: 'ENVIRONMENT_UPDATED',
  ENVIRONMENT_DELETED: 'ENVIRONMENT_DELETED',
  SERVICE_CREATED: 'SERVICE_CREATED',
  SERVICE_UPDATED: 'SERVICE_UPDATED',
  SERVICE_PAUSED: 'SERVICE_PAUSED',
  SERVICE_RESUMED: 'SERVICE_RESUMED',
  SERVICE_ARCHIVED: 'SERVICE_ARCHIVED',
  SERVICE_MANUAL_CHECK_REQUESTED: 'SERVICE_MANUAL_CHECK_REQUESTED',
  INGESTION_CREDENTIAL_CREATED: 'INGESTION_CREDENTIAL_CREATED',
  INGESTION_CREDENTIAL_ROTATED: 'INGESTION_CREDENTIAL_ROTATED',
  INGESTION_CREDENTIAL_REVOKED: 'INGESTION_CREDENTIAL_REVOKED',
  INCIDENT_CREATED: 'INCIDENT_CREATED',
  INCIDENT_STATUS_CHANGED: 'INCIDENT_STATUS_CHANGED',
  INCIDENT_ASSIGNED: 'INCIDENT_ASSIGNED',
  INCIDENT_SEVERITY_CHANGED: 'INCIDENT_SEVERITY_CHANGED',
  INCIDENT_COMMENT_ADDED: 'INCIDENT_COMMENT_ADDED',
  INCIDENT_RULE_UPDATED: 'INCIDENT_RULE_UPDATED',
  KNOWLEDGE_CREATED: 'KNOWLEDGE_CREATED',
  KNOWLEDGE_VERSION_CREATED: 'KNOWLEDGE_VERSION_CREATED',
  KNOWLEDGE_ARCHIVED: 'KNOWLEDGE_ARCHIVED',
  KNOWLEDGE_INDEXED: 'KNOWLEDGE_INDEXED',
  KNOWLEDGE_INDEX_FAILED: 'KNOWLEDGE_INDEX_FAILED',
  AI_INVESTIGATION_REQUESTED: 'AI_INVESTIGATION_REQUESTED',
  AI_INVESTIGATION_COMPLETED: 'AI_INVESTIGATION_COMPLETED',
  AI_INVESTIGATION_FAILED: 'AI_INVESTIGATION_FAILED',
  MCP_TOOL_EXECUTED: 'MCP_TOOL_EXECUTED',
  MCP_TOOL_DENIED: 'MCP_TOOL_DENIED',
  ASSISTANT_CONVERSATION_CREATED: 'ASSISTANT_CONVERSATION_CREATED',
  ASSISTANT_CONVERSATION_ARCHIVED: 'ASSISTANT_CONVERSATION_ARCHIVED',
  ASSISTANT_MESSAGE_COMPLETED: 'ASSISTANT_MESSAGE_COMPLETED',
  ASSISTANT_MESSAGE_FAILED: 'ASSISTANT_MESSAGE_FAILED',
  NOTIFICATION_PREFERENCES_UPDATED: 'NOTIFICATION_PREFERENCES_UPDATED',
  NOTIFICATION_EMAIL_QUEUED: 'NOTIFICATION_EMAIL_QUEUED',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

const FORBIDDEN_METADATA_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'token',
  'tokenhash',
  'token_hash',
  'secret',
  'authorization',
  'cookie',
  'body',
]);

function sanitizeMetadata(
  metadata?: Record<string, string | number | boolean | null>,
): Prisma.InputJsonValue | undefined {
  if (!metadata) return undefined;
  const clean: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (FORBIDDEN_METADATA_KEYS.has(key.toLowerCase())) continue;
    clean[key] = value;
  }
  return clean;
}

export function stripForbiddenAuditKeys(metadata: unknown): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return null;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata as Record<string, unknown>)) {
    if (FORBIDDEN_METADATA_KEYS.has(key.toLowerCase())) continue;
    clean[key] = value;
  }
  return clean;
}

export function createAuditService(repository: AuditRepository) {
  return {
    async record(
      db: DbClient,
      event: {
        workspaceId?: string | null;
        actorUserId?: string | null;
        action: AuditAction;
        resourceType: string;
        resourceId?: string | null;
        correlationId?: string | null;
        metadata?: Record<string, string | number | boolean | null>;
      },
    ) {
      return repository.create(db, {
        workspaceId: event.workspaceId ?? null,
        actorUserId: event.actorUserId ?? null,
        action: event.action,
        resourceType: event.resourceType,
        resourceId: event.resourceId ?? null,
        correlationId: event.correlationId ?? null,
        metadata: sanitizeMetadata(event.metadata),
      });
    },

    async listForWorkspace(
      db: DbClient,
      params: {
        workspaceId: string;
        query: ListWorkspaceAuditLogsQuery;
        requestId: string;
      },
    ) {
      try {
        const cursor = params.query.cursor ? decodeCursor(params.query.cursor) : undefined;
        const rows = await repository.listByWorkspace(db, {
          workspaceId: params.workspaceId,
          limit: params.query.limit,
          cursor,
          action: params.query.action,
          actorUserId: params.query.actorUserId,
          resourceType: params.query.resourceType,
          resourceId: params.query.resourceId,
          from: params.query.from ? new Date(params.query.from) : undefined,
          to: params.query.to ? new Date(params.query.to) : undefined,
        });

        const page = buildCursorPage(rows, params.query.limit, (r) => r.createdAt);
        return {
          success: true as const,
          data: page.items.map((row) => ({
            id: row.id,
            workspaceId: row.workspaceId,
            action: row.action,
            resourceType: row.resourceType,
            resourceId: row.resourceId,
            correlationId: row.correlationId,
            metadata: stripForbiddenAuditKeys(row.metadata),
            createdAt: row.createdAt.toISOString(),
            actor: row.actorUser
              ? {
                  id: row.actorUser.id,
                  fullName: row.actorUser.fullName,
                  email: row.actorUser.email,
                }
              : null,
          })),
          pagination: page.pagination,
          requestId: params.requestId,
        };
      } catch (err) {
        if (isDatabaseUnavailableError(err)) {
          throw new ServiceUnavailableError('Database service is temporarily unavailable.');
        }
        throw err;
      }
    },
  };
}

export type AuditService = ReturnType<typeof createAuditService>;
