import type { Prisma } from '../../generated/prisma/client.js';
import type { WorkspaceRole } from '../../generated/prisma/enums.js';
import type { DbClient } from '../users/user.repository.js';

export interface CreateWorkspaceInput {
  name: string;
  slug: string;
  createdById: string;
  isDemo?: boolean;
}

export interface AddWorkspaceMemberInput {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
}

export function createWorkspaceRepository() {
  return {
    async createWorkspace(db: DbClient, input: CreateWorkspaceInput) {
      return db.workspace.create({
        data: {
          name: input.name,
          slug: input.slug,
          createdById: input.createdById,
          isDemo: input.isDemo ?? false,
        },
      });
    },

    async addMember(db: DbClient, input: AddWorkspaceMemberInput) {
      return db.workspaceMember.create({
        data: {
          workspaceId: input.workspaceId,
          userId: input.userId,
          role: input.role,
        },
      });
    },

    async listActiveForUser(
      db: DbClient,
      params: {
        userId: string;
        limit: number;
        cursor?: { timestamp: Date; id: string };
        search?: string;
        sort: 'createdAt' | 'name';
        order: 'asc' | 'desc';
      },
    ) {
      const where: Prisma.WorkspaceMemberWhereInput = {
        userId: params.userId,
        workspace: {
          archivedAt: null,
          ...(params.search
            ? {
                OR: [
                  { name: { contains: params.search, mode: 'insensitive' } },
                  { slug: { contains: params.search, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
      };

      if (params.cursor && params.sort === 'createdAt') {
        where.AND = [
          params.order === 'desc'
            ? {
                OR: [
                  { workspace: { createdAt: { lt: params.cursor.timestamp } } },
                  {
                    AND: [
                      { workspace: { createdAt: params.cursor.timestamp } },
                      { workspaceId: { lt: params.cursor.id } },
                    ],
                  },
                ],
              }
            : {
                OR: [
                  { workspace: { createdAt: { gt: params.cursor.timestamp } } },
                  {
                    AND: [
                      { workspace: { createdAt: params.cursor.timestamp } },
                      { workspaceId: { gt: params.cursor.id } },
                    ],
                  },
                ],
              },
        ];
      }

      return db.workspaceMember.findMany({
        where,
        take: params.limit + 1,
        orderBy:
          params.sort === 'name'
            ? [{ workspace: { name: params.order } }, { workspaceId: 'asc' }]
            : [{ workspace: { createdAt: params.order } }, { workspaceId: params.order }],
        select: {
          id: true,
          role: true,
          joinedAt: true,
          workspace: {
            select: {
              id: true,
              name: true,
              slug: true,
              createdAt: true,
              updatedAt: true,
              archivedAt: true,
              _count: {
                select: {
                  projects: {
                    where: { archivedAt: null },
                  },
                },
              },
            },
          },
        },
      });
    },

    async findActiveDetailById(db: DbClient, workspaceId: string) {
      return db.workspace.findFirst({
        where: { id: workspaceId, archivedAt: null },
        select: {
          id: true,
          name: true,
          slug: true,
          createdAt: true,
          updatedAt: true,
          archivedAt: true,
          _count: {
            select: {
              projects: {
                where: { archivedAt: null },
              },
              members: true,
            },
          },
        },
      });
    },

    async updateActive(db: DbClient, workspaceId: string, name: string) {
      return db.workspace.updateMany({
        where: { id: workspaceId, archivedAt: null },
        data: { name },
      });
    },

    async archiveActive(db: DbClient, workspaceId: string, archivedAt: Date) {
      return db.workspace.updateMany({
        where: { id: workspaceId, archivedAt: null },
        data: { archivedAt },
      });
    },
  };
}

export type WorkspaceRepository = ReturnType<typeof createWorkspaceRepository>;
