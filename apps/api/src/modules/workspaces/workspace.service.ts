import type { AuthorizationService } from '../../authorization/authorization.service.js';
import { PERMISSIONS } from '../../authorization/permissions.js';
import { ConflictError, NotFoundError, ServiceUnavailableError } from '../../lib/errors.js';
import type { PrismaClient } from '../../lib/prisma.js';
import { isDatabaseUnavailableError, isWorkspaceSlugConflict } from '../../lib/prisma-errors.js';
import { buildCursorPage, decodeCursor } from '../../utils/pagination.js';
import { buildWorkspaceSlugCandidate } from '../../utils/slug.js';
import { AUDIT_ACTIONS, type AuditService } from '../audit/audit.service.js';
import { mapWorkspaceDetail, mapWorkspaceListItem } from './workspace.mapper.js';
import type { WorkspaceRepository } from './workspace.repository.js';
import type { ListWorkspacesQuery } from './workspace.validation.js';

const MAX_SLUG_ATTEMPTS = 5;

export interface WorkspaceServiceDeps {
  prisma: PrismaClient;
  workspaceRepository: WorkspaceRepository;
  authorizationService: AuthorizationService;
  auditService: AuditService;
}

function rethrowIfDbUnavailable(err: unknown): never {
  if (isDatabaseUnavailableError(err)) {
    throw new ServiceUnavailableError('Database service is temporarily unavailable.');
  }
  throw err;
}

export function createWorkspaceService(deps: WorkspaceServiceDeps) {
  const { prisma, workspaceRepository, authorizationService, auditService } = deps;

  return {
    async listForUser(params: { userId: string; query: ListWorkspacesQuery; requestId: string }) {
      try {
        const cursor = params.query.cursor ? decodeCursor(params.query.cursor) : undefined;
        const rows = await workspaceRepository.listActiveForUser(prisma, {
          userId: params.userId,
          limit: params.query.limit,
          cursor: params.query.sort === 'createdAt' ? cursor : undefined,
          search: params.query.search,
          sort: params.query.sort,
          order: params.query.order,
        });

        const page = buildCursorPage(
          rows.map((r) => ({ ...r, id: r.workspace.id })),
          params.query.limit,
          (r) => r.workspace.createdAt,
        );

        return {
          success: true as const,
          data: page.items.map(mapWorkspaceListItem),
          pagination: page.pagination,
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async createWorkspace(params: { userId: string; name: string; requestId: string }) {
      for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
        const slug = buildWorkspaceSlugCandidate(params.name, attempt);
        try {
          const result = await prisma.$transaction(async (tx) => {
            const workspace = await workspaceRepository.createWorkspace(tx, {
              name: params.name,
              slug,
              createdById: params.userId,
            });
            await workspaceRepository.addMember(tx, {
              workspaceId: workspace.id,
              userId: params.userId,
              role: 'ADMIN',
            });
            await auditService.record(tx, {
              workspaceId: workspace.id,
              actorUserId: params.userId,
              action: AUDIT_ACTIONS.WORKSPACE_CREATED,
              resourceType: 'workspace',
              resourceId: workspace.id,
              correlationId: params.requestId,
              metadata: { slug: workspace.slug },
            });
            await auditService.record(tx, {
              workspaceId: workspace.id,
              actorUserId: params.userId,
              action: AUDIT_ACTIONS.MEMBER_ADDED,
              resourceType: 'workspace_member',
              resourceId: params.userId,
              correlationId: params.requestId,
              metadata: { role: 'ADMIN', source: 'workspace_creator' },
            });

            const detail = await workspaceRepository.findActiveDetailById(tx, workspace.id);
            return detail;
          });

          if (!result) {
            throw new NotFoundError('Workspace not found.');
          }

          return {
            success: true as const,
            data: { workspace: mapWorkspaceDetail(result, 'ADMIN') },
            requestId: params.requestId,
          };
        } catch (err) {
          if (isWorkspaceSlugConflict(err) && attempt < MAX_SLUG_ATTEMPTS - 1) {
            continue;
          }
          if (isWorkspaceSlugConflict(err)) {
            throw new ConflictError('Could not allocate a unique workspace slug. Please retry.');
          }
          rethrowIfDbUnavailable(err);
        }
      }
      throw new ConflictError('Could not allocate a unique workspace slug. Please retry.');
    },

    async getWorkspace(params: { userId: string; workspaceId: string; requestId: string }) {
      try {
        const access = await authorizationService.resolveWorkspaceAccess(
          params.userId,
          params.workspaceId,
        );
        const detail = await workspaceRepository.findActiveDetailById(prisma, params.workspaceId);
        if (!detail) {
          throw new NotFoundError('Workspace not found.');
        }
        return {
          success: true as const,
          data: { workspace: mapWorkspaceDetail(detail, access.role) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async updateWorkspace(params: {
      userId: string;
      workspaceId: string;
      name: string;
      requestId: string;
    }) {
      try {
        const updated = await prisma.$transaction(async (tx) => {
          const access = await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.userId,
            params.workspaceId,
            PERMISSIONS.WORKSPACE_UPDATE,
          );

          const res = await workspaceRepository.updateActive(tx, params.workspaceId, params.name);
          if (res.count === 0) {
            throw new NotFoundError('Workspace not found.');
          }

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.userId,
            action: AUDIT_ACTIONS.WORKSPACE_UPDATED,
            resourceType: 'workspace',
            resourceId: params.workspaceId,
            correlationId: params.requestId,
            metadata: { updatedFields: 'name' },
          });

          const detail = await workspaceRepository.findActiveDetailById(tx, params.workspaceId);
          if (!detail) {
            throw new NotFoundError('Workspace not found.');
          }
          return { detail, role: access.role };
        });

        return {
          success: true as const,
          data: { workspace: mapWorkspaceDetail(updated.detail, updated.role) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async archiveWorkspace(params: { userId: string; workspaceId: string; requestId: string }) {
      try {
        await prisma.$transaction(async (tx) => {
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.userId,
            params.workspaceId,
            PERMISSIONS.WORKSPACE_ARCHIVE,
          );

          const now = new Date();
          const res = await workspaceRepository.archiveActive(tx, params.workspaceId, now);
          if (res.count === 0) {
            throw new NotFoundError('Workspace not found.');
          }

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.userId,
            action: AUDIT_ACTIONS.WORKSPACE_ARCHIVED,
            resourceType: 'workspace',
            resourceId: params.workspaceId,
            correlationId: params.requestId,
            metadata: { archived: true },
          });
        });

        return {
          success: true as const,
          message: 'Workspace archived.',
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },
  };
}

export type WorkspaceService = ReturnType<typeof createWorkspaceService>;
