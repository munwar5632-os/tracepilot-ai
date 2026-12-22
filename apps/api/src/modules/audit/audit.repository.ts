import type { Prisma } from '../../generated/prisma/client.js';
import type { DbClient } from '../users/user.repository.js';

export interface CreateAuditLogInput {
  workspaceId?: string | null;
  actorUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  correlationId?: string | null;
  metadata?: Prisma.InputJsonValue;
}

/**
 * Append-only audit repository: intentionally exposes create and read-only workspace listing only.
 */
export function createAuditRepository() {
  return {
    async create(db: DbClient, input: CreateAuditLogInput) {
      return db.auditLog.create({
        data: {
          workspaceId: input.workspaceId ?? null,
          actorUserId: input.actorUserId ?? null,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId ?? null,
          correlationId: input.correlationId ?? null,
          metadata: input.metadata,
        },
      });
    },

    async listByWorkspace(
      db: DbClient,
      params: {
        workspaceId: string;
        limit: number;
        cursor?: { timestamp: Date; id: string };
        action?: string;
        actorUserId?: string;
        resourceType?: string;
        resourceId?: string;
        from?: Date;
        to?: Date;
      },
    ) {
      const where: Prisma.AuditLogWhereInput = {
        workspaceId: params.workspaceId,
        ...(params.action ? { action: params.action } : {}),
        ...(params.actorUserId ? { actorUserId: params.actorUserId } : {}),
        ...(params.resourceType ? { resourceType: params.resourceType } : {}),
        ...(params.resourceId ? { resourceId: params.resourceId } : {}),
      };

      const andClauses: Prisma.AuditLogWhereInput[] = [];
      if (params.from) {
        andClauses.push({ createdAt: { gte: params.from } });
      }
      if (params.to) {
        andClauses.push({ createdAt: { lte: params.to } });
      }
      if (params.cursor) {
        andClauses.push({
          OR: [
            { createdAt: { lt: params.cursor.timestamp } },
            {
              AND: [{ createdAt: params.cursor.timestamp }, { id: { lt: params.cursor.id } }],
            },
          ],
        });
      }
      if (andClauses.length > 0) {
        where.AND = andClauses;
      }

      return db.auditLog.findMany({
        where,
        take: params.limit + 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          workspaceId: true,
          actorUserId: true,
          action: true,
          resourceType: true,
          resourceId: true,
          correlationId: true,
          metadata: true,
          createdAt: true,
          actorUser: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
        },
      });
    },
  };
}

export type AuditRepository = ReturnType<typeof createAuditRepository>;
