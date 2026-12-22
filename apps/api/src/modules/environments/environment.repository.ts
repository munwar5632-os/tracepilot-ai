import type { Prisma } from '../../generated/prisma/client.js';
import type { EnvironmentType } from '../../generated/prisma/enums.js';
import type { DbClient } from '../users/user.repository.js';

export interface EnvironmentDto {
  id: string;
  workspaceId: string;
  projectId: string;
  name: string;
  slug: string;
  type: EnvironmentType;
  createdAt: string;
  updatedAt: string;
}

export function mapEnvironment(env: {
  id: string;
  workspaceId: string;
  projectId: string;
  name: string;
  slug: string;
  type: EnvironmentType;
  createdAt: Date;
  updatedAt: Date;
}): EnvironmentDto {
  return {
    id: env.id,
    workspaceId: env.workspaceId,
    projectId: env.projectId,
    name: env.name,
    slug: env.slug,
    type: env.type,
    createdAt: env.createdAt.toISOString(),
    updatedAt: env.updatedAt.toISOString(),
  };
}

const environmentSelect = {
  id: true,
  workspaceId: true,
  projectId: true,
  name: true,
  slug: true,
  type: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.EnvironmentSelect;

export function createEnvironmentRepository() {
  return {
    async findActiveParentProject(db: DbClient, workspaceId: string, projectId: string) {
      return db.project.findFirst({
        where: {
          id: projectId,
          workspaceId,
          archivedAt: null,
          workspace: { archivedAt: null },
        },
        select: { id: true, workspaceId: true },
      });
    },

    async listByProject(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        limit: number;
        cursor?: { timestamp: Date; id: string };
        type?: EnvironmentType;
        search?: string;
      },
    ) {
      const where: Prisma.EnvironmentWhereInput = {
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        project: {
          archivedAt: null,
          workspace: { archivedAt: null },
        },
        ...(params.type ? { type: params.type } : {}),
        ...(params.search
          ? {
              OR: [
                { name: { contains: params.search, mode: 'insensitive' } },
                { slug: { contains: params.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };

      if (params.cursor) {
        where.AND = [
          {
            OR: [
              { createdAt: { gt: params.cursor.timestamp } },
              {
                AND: [{ createdAt: params.cursor.timestamp }, { id: { gt: params.cursor.id } }],
              },
            ],
          },
        ];
      }

      return db.environment.findMany({
        where,
        take: params.limit + 1,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: environmentSelect,
      });
    },

    async findById(db: DbClient, workspaceId: string, projectId: string, environmentId: string) {
      return db.environment.findFirst({
        where: {
          id: environmentId,
          projectId,
          workspaceId,
          project: {
            archivedAt: null,
            workspace: { archivedAt: null },
          },
        },
        select: environmentSelect,
      });
    },

    async create(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        name: string;
        slug: string;
        type: EnvironmentType;
      },
    ) {
      return db.environment.create({
        data: {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          name: params.name,
          slug: params.slug,
          type: params.type,
        },
        select: environmentSelect,
      });
    },

    async update(
      db: DbClient,
      workspaceId: string,
      projectId: string,
      environmentId: string,
      data: { name?: string; type?: EnvironmentType },
    ) {
      return db.environment.updateMany({
        where: {
          id: environmentId,
          projectId,
          workspaceId,
          project: {
            archivedAt: null,
            workspace: { archivedAt: null },
          },
        },
        data,
      });
    },

    /**
     * Locks all environments for the project deterministically to protect last-environment rule.
     */
    async lockProjectEnvironmentsForUpdate(
      db: DbClient,
      workspaceId: string,
      projectId: string,
    ): Promise<Array<{ id: string }>> {
      return db.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM environments
        WHERE workspace_id = ${workspaceId}::uuid
          AND project_id = ${projectId}::uuid
        ORDER BY id ASC
        FOR UPDATE
      `;
    },

    async delete(db: DbClient, workspaceId: string, projectId: string, environmentId: string) {
      return db.environment.deleteMany({
        where: {
          id: environmentId,
          projectId,
          workspaceId,
        },
      });
    },
  };
}

export type EnvironmentRepository = ReturnType<typeof createEnvironmentRepository>;
