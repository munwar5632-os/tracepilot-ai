import type { AuthorizationService } from '../../authorization/authorization.service.js';
import { PERMISSIONS } from '../../authorization/permissions.js';
import { ConflictError, NotFoundError, ServiceUnavailableError } from '../../lib/errors.js';
import type { PrismaClient } from '../../lib/prisma.js';
import { isDatabaseUnavailableError, isProjectSlugConflict } from '../../lib/prisma-errors.js';
import { buildCursorPage, decodeCursor } from '../../utils/pagination.js';
import { buildProjectSlug } from '../../utils/slug.js';
import { AUDIT_ACTIONS, type AuditService } from '../audit/audit.service.js';
import { mapProject } from './project.mapper.js';
import type { ProjectRepository } from './project.repository.js';
import type { ListProjectsQuery } from './project.validation.js';

const MAX_AUTO_SLUG_ATTEMPTS = 5;

export interface ProjectServiceDeps {
  prisma: PrismaClient;
  projectRepository: ProjectRepository;
  authorizationService: AuthorizationService;
  auditService: AuditService;
}

function rethrowIfDbUnavailable(err: unknown): never {
  if (isDatabaseUnavailableError(err)) {
    throw new ServiceUnavailableError('Database service is temporarily unavailable.');
  }
  throw err;
}

export function createProjectService(deps: ProjectServiceDeps) {
  const { prisma, projectRepository, authorizationService, auditService } = deps;

  return {
    async listProjects(params: {
      workspaceId: string;
      query: ListProjectsQuery;
      requestId: string;
    }) {
      try {
        const cursor = params.query.cursor ? decodeCursor(params.query.cursor) : undefined;
        const rows = await projectRepository.listByWorkspace(prisma, {
          workspaceId: params.workspaceId,
          limit: params.query.limit,
          cursor: params.query.sort === 'createdAt' ? cursor : undefined,
          search: params.query.search,
          sort: params.query.sort,
          order: params.query.order,
        });
        const page = buildCursorPage(rows, params.query.limit, (r) => r.createdAt);
        return {
          success: true as const,
          data: page.items.map(mapProject),
          pagination: page.pagination,
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async getProject(params: { workspaceId: string; projectId: string; requestId: string }) {
      try {
        const project = await projectRepository.findActiveById(
          prisma,
          params.workspaceId,
          params.projectId,
        );
        if (!project) {
          throw new NotFoundError('Project not found.');
        }
        return {
          success: true as const,
          data: { project: mapProject(project) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async createProject(params: {
      actorUserId: string;
      workspaceId: string;
      name: string;
      slug?: string;
      description?: string | null;
      requestId: string;
    }) {
      const hasExplicitSlug = Boolean(params.slug);
      const maxAttempts = hasExplicitSlug ? 1 : MAX_AUTO_SLUG_ATTEMPTS;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const candidateSlug = params.slug ?? buildProjectSlug(params.name, attempt);
        try {
          const project = await prisma.$transaction(async (tx) => {
            await authorizationService.assertWorkspacePermissionInTx(
              tx,
              params.actorUserId,
              params.workspaceId,
              PERMISSIONS.PROJECT_CREATE,
            );

            const created = await projectRepository.createProject(tx, {
              workspaceId: params.workspaceId,
              name: params.name,
              slug: candidateSlug,
              description: params.description ?? null,
              createdById: params.actorUserId,
            });

            const defaultEnv = await projectRepository.createDefaultEnvironment(tx, {
              workspaceId: params.workspaceId,
              projectId: created.id,
            });

            await auditService.record(tx, {
              workspaceId: params.workspaceId,
              actorUserId: params.actorUserId,
              action: AUDIT_ACTIONS.PROJECT_CREATED,
              resourceType: 'project',
              resourceId: created.id,
              correlationId: params.requestId,
              metadata: { slug: created.slug },
            });

            await auditService.record(tx, {
              workspaceId: params.workspaceId,
              actorUserId: params.actorUserId,
              action: AUDIT_ACTIONS.ENVIRONMENT_CREATED,
              resourceType: 'environment',
              resourceId: defaultEnv.id,
              correlationId: params.requestId,
              metadata: { projectId: created.id, slug: defaultEnv.slug, type: defaultEnv.type },
            });

            const withCount = await projectRepository.findActiveById(
              tx,
              params.workspaceId,
              created.id,
            );
            return withCount ?? { ...created, _count: { environments: 1 } };
          });

          return {
            success: true as const,
            data: { project: mapProject(project) },
            requestId: params.requestId,
          };
        } catch (err) {
          if (isProjectSlugConflict(err)) {
            if (!hasExplicitSlug && attempt < maxAttempts - 1) {
              continue;
            }
            throw new ConflictError(
              'A project with this slug already exists in the workspace.',
              'PROJECT_SLUG_CONFLICT',
            );
          }
          rethrowIfDbUnavailable(err);
        }
      }

      throw new ConflictError(
        'Could not allocate a unique project slug in this workspace.',
        'PROJECT_SLUG_CONFLICT',
      );
    },

    async updateProject(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      name?: string;
      description?: string | null;
      requestId: string;
    }) {
      try {
        const updated = await prisma.$transaction(async (tx) => {
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.actorUserId,
            params.workspaceId,
            PERMISSIONS.PROJECT_UPDATE,
          );

          const data: { name?: string; description?: string | null } = {};
          if (params.name !== undefined) data.name = params.name;
          if (params.description !== undefined) data.description = params.description;

          const res = await projectRepository.updateActive(
            tx,
            params.workspaceId,
            params.projectId,
            data,
          );
          if (res.count === 0) {
            throw new NotFoundError('Project not found.');
          }

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.PROJECT_UPDATED,
            resourceType: 'project',
            resourceId: params.projectId,
            correlationId: params.requestId,
            metadata: {
              updatedFields: Object.keys(data).join(','),
            },
          });

          const project = await projectRepository.findActiveById(
            tx,
            params.workspaceId,
            params.projectId,
          );
          if (!project) {
            throw new NotFoundError('Project not found.');
          }
          return project;
        });

        return {
          success: true as const,
          data: { project: mapProject(updated) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async archiveProject(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      requestId: string;
    }) {
      try {
        await prisma.$transaction(async (tx) => {
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.actorUserId,
            params.workspaceId,
            PERMISSIONS.PROJECT_ARCHIVE,
          );

          const res = await projectRepository.archiveActive(
            tx,
            params.workspaceId,
            params.projectId,
            new Date(),
          );
          if (res.count === 0) {
            throw new NotFoundError('Project not found.');
          }

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.PROJECT_ARCHIVED,
            resourceType: 'project',
            resourceId: params.projectId,
            correlationId: params.requestId,
            metadata: { archived: true },
          });
        });

        return {
          success: true as const,
          message: 'Project archived.',
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },
  };
}

export type ProjectService = ReturnType<typeof createProjectService>;
