import type { Prisma } from '../../generated/prisma/client.js';
import type { DbClient } from '../users/user.repository.js';

const projectSelect = {
  id: true,
  workspaceId: true,
  name: true,
  slug: true,
  description: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  archivedAt: true,
  _count: {
    select: {
      environments: true,
    },
  },
} satisfies Prisma.ProjectSelect;

export function createProjectRepository() {
  return {
    async listByWorkspace(
      db: DbClient,
      params: {
        workspaceId: string;
        limit: number;
        cursor?: { timestamp: Date; id: string };
        search?: string;
        sort: 'createdAt' | 'name';
        order: 'asc' | 'desc';
      },
    ) {
      const where: Prisma.ProjectWhereInput = {
        workspaceId: params.workspaceId,
        archivedAt: null,
        workspace: { archivedAt: null },
        ...(params.search
          ? {
              OR: [
                { name: { contains: params.search, mode: 'insensitive' } },
                { slug: { contains: params.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };

      if (params.cursor && params.sort === 'createdAt') {
        where.AND = [
          params.order === 'desc'
            ? {
                OR: [
                  { createdAt: { lt: params.cursor.timestamp } },
                  {
                    AND: [{ createdAt: params.cursor.timestamp }, { id: { lt: params.cursor.id } }],
                  },
                ],
              }
            : {
                OR: [
                  { createdAt: { gt: params.cursor.timestamp } },
                  {
                    AND: [{ createdAt: params.cursor.timestamp }, { id: { gt: params.cursor.id } }],
                  },
                ],
              },
        ];
      }

      return db.project.findMany({
        where,
        take: params.limit + 1,
        orderBy:
          params.sort === 'name'
            ? [{ name: params.order }, { id: 'asc' }]
            : [{ createdAt: params.order }, { id: params.order }],
        select: projectSelect,
      });
    },

    async findActiveById(db: DbClient, workspaceId: string, projectId: string) {
      return db.project.findFirst({
        where: {
          id: projectId,
          workspaceId,
          archivedAt: null,
          workspace: { archivedAt: null },
        },
        select: projectSelect,
      });
    },

    async createProject(
      db: DbClient,
      params: {
        workspaceId: string;
        name: string;
        slug: string;
        description: string | null;
        createdById: string;
      },
    ) {
      return db.project.create({
        data: {
          workspaceId: params.workspaceId,
          name: params.name,
          slug: params.slug,
          description: params.description,
          createdById: params.createdById,
        },
        select: projectSelect,
      });
    },

    async createDefaultEnvironment(
      db: DbClient,
      params: { workspaceId: string; projectId: string },
    ) {
      return db.environment.create({
        data: {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          name: 'Development',
          slug: 'development',
          type: 'DEVELOPMENT',
        },
      });
    },

    async updateActive(
      db: DbClient,
      workspaceId: string,
      projectId: string,
      data: { name?: string; description?: string | null },
    ) {
      return db.project.updateMany({
        where: {
          id: projectId,
          workspaceId,
          archivedAt: null,
          workspace: { archivedAt: null },
        },
        data,
      });
    },

    async archiveActive(db: DbClient, workspaceId: string, projectId: string, archivedAt: Date) {
      return db.project.updateMany({
        where: {
          id: projectId,
          workspaceId,
          archivedAt: null,
          workspace: { archivedAt: null },
        },
        data: { archivedAt },
      });
    },
  };
}

export type ProjectRepository = ReturnType<typeof createProjectRepository>;
