import type { AuthorizationService } from '../../authorization/authorization.service.js';
import { PERMISSIONS } from '../../authorization/permissions.js';
import type { EnvironmentType } from '../../generated/prisma/enums.js';
import { ConflictError, NotFoundError, ServiceUnavailableError } from '../../lib/errors.js';
import type { PrismaClient } from '../../lib/prisma.js';
import {
  isDatabaseUnavailableError,
  isEnvironmentSlugConflict,
  isForeignKeyRestrictError,
} from '../../lib/prisma-errors.js';
import { buildCursorPage, decodeCursor } from '../../utils/pagination.js';
import { buildEnvironmentSlug } from '../../utils/slug.js';
import { AUDIT_ACTIONS, type AuditService } from '../audit/audit.service.js';
import { mapEnvironment, type EnvironmentRepository } from './environment.repository.js';
import type { ListEnvironmentsQuery } from './environment.validation.js';

export interface EnvironmentServiceDeps {
  prisma: PrismaClient;
  environmentRepository: EnvironmentRepository;
  authorizationService: AuthorizationService;
  auditService: AuditService;
}

function rethrowIfDbUnavailable(err: unknown): never {
  if (isDatabaseUnavailableError(err)) {
    throw new ServiceUnavailableError('Database service is temporarily unavailable.');
  }
  throw err;
}

export function createEnvironmentService(deps: EnvironmentServiceDeps) {
  const { prisma, environmentRepository, authorizationService, auditService } = deps;

  return {
    async listEnvironments(params: {
      workspaceId: string;
      projectId: string;
      query: ListEnvironmentsQuery;
      requestId: string;
    }) {
      try {
        const parent = await environmentRepository.findActiveParentProject(
          prisma,
          params.workspaceId,
          params.projectId,
        );
        if (!parent) {
          throw new NotFoundError('Project not found.');
        }

        const cursor = params.query.cursor ? decodeCursor(params.query.cursor) : undefined;
        const rows = await environmentRepository.listByProject(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          limit: params.query.limit,
          cursor,
          type: params.query.type,
          search: params.query.search,
        });
        const page = buildCursorPage(rows, params.query.limit, (r) => r.createdAt);
        return {
          success: true as const,
          data: page.items.map(mapEnvironment),
          pagination: page.pagination,
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async getEnvironment(params: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      requestId: string;
    }) {
      try {
        const env = await environmentRepository.findById(
          prisma,
          params.workspaceId,
          params.projectId,
          params.environmentId,
        );
        if (!env) {
          throw new NotFoundError('Environment not found.');
        }
        return {
          success: true as const,
          data: { environment: mapEnvironment(env) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async createEnvironment(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      name: string;
      slug?: string;
      type: EnvironmentType;
      requestId: string;
    }) {
      const slug = params.slug ?? buildEnvironmentSlug(params.name);
      try {
        const created = await prisma.$transaction(async (tx) => {
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.actorUserId,
            params.workspaceId,
            PERMISSIONS.ENVIRONMENT_CREATE,
          );

          const parent = await environmentRepository.findActiveParentProject(
            tx,
            params.workspaceId,
            params.projectId,
          );
          if (!parent) {
            throw new NotFoundError('Project not found.');
          }

          const env = await environmentRepository.create(tx, {
            workspaceId: params.workspaceId,
            projectId: params.projectId,
            name: params.name,
            slug,
            type: params.type,
          });

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.ENVIRONMENT_CREATED,
            resourceType: 'environment',
            resourceId: env.id,
            correlationId: params.requestId,
            metadata: { projectId: params.projectId, slug: env.slug, type: env.type },
          });

          return env;
        });

        return {
          success: true as const,
          data: { environment: mapEnvironment(created) },
          requestId: params.requestId,
        };
      } catch (err) {
        if (isEnvironmentSlugConflict(err)) {
          throw new ConflictError(
            'An environment with this slug already exists in the project.',
            'ENVIRONMENT_SLUG_CONFLICT',
          );
        }
        rethrowIfDbUnavailable(err);
      }
    },

    async updateEnvironment(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      name?: string;
      type?: EnvironmentType;
      requestId: string;
    }) {
      try {
        const updated = await prisma.$transaction(async (tx) => {
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.actorUserId,
            params.workspaceId,
            PERMISSIONS.ENVIRONMENT_UPDATE,
          );

          const data: { name?: string; type?: EnvironmentType } = {};
          if (params.name !== undefined) data.name = params.name;
          if (params.type !== undefined) data.type = params.type;

          const res = await environmentRepository.update(
            tx,
            params.workspaceId,
            params.projectId,
            params.environmentId,
            data,
          );
          if (res.count === 0) {
            throw new NotFoundError('Environment not found.');
          }

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.ENVIRONMENT_UPDATED,
            resourceType: 'environment',
            resourceId: params.environmentId,
            correlationId: params.requestId,
            metadata: {
              projectId: params.projectId,
              updatedFields: Object.keys(data).join(','),
            },
          });

          const env = await environmentRepository.findById(
            tx,
            params.workspaceId,
            params.projectId,
            params.environmentId,
          );
          if (!env) {
            throw new NotFoundError('Environment not found.');
          }
          return env;
        });

        return {
          success: true as const,
          data: { environment: mapEnvironment(updated) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async deleteEnvironment(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      requestId: string;
    }) {
      try {
        await prisma.$transaction(async (tx) => {
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.actorUserId,
            params.workspaceId,
            PERMISSIONS.ENVIRONMENT_DELETE,
          );

          const parent = await environmentRepository.findActiveParentProject(
            tx,
            params.workspaceId,
            params.projectId,
          );
          if (!parent) {
            throw new NotFoundError('Project not found.');
          }

          const lockedEnvs = await environmentRepository.lockProjectEnvironmentsForUpdate(
            tx,
            params.workspaceId,
            params.projectId,
          );
          const target = lockedEnvs.find((e) => e.id === params.environmentId);
          if (!target) {
            throw new NotFoundError('Environment not found.');
          }

          if (lockedEnvs.length <= 1) {
            throw new ConflictError(
              'Cannot delete the last remaining environment in a project.',
              'LAST_ENVIRONMENT_PROTECTED',
            );
          }

          const serviceCount = await tx.monitoredService.count({
            where: {
              workspaceId: params.workspaceId,
              projectId: params.projectId,
              environmentId: params.environmentId,
            },
          });
          if (serviceCount > 0) {
            throw new ConflictError(
              'Cannot delete an environment that has monitored services or check history.',
              'ENVIRONMENT_HAS_SERVICES',
            );
          }

          try {
            await environmentRepository.delete(
              tx,
              params.workspaceId,
              params.projectId,
              params.environmentId,
            );
          } catch (delErr) {
            if (isForeignKeyRestrictError(delErr)) {
              throw new ConflictError(
                'Cannot delete an environment that has monitored services or check history.',
                'ENVIRONMENT_HAS_SERVICES',
              );
            }
            throw delErr;
          }

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.ENVIRONMENT_DELETED,
            resourceType: 'environment',
            resourceId: params.environmentId,
            correlationId: params.requestId,
            metadata: { projectId: params.projectId },
          });
        });

        return {
          success: true as const,
          message: 'Environment deleted.',
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },
  };
}

export type EnvironmentService = ReturnType<typeof createEnvironmentService>;
