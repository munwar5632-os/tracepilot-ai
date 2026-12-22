import { ForbiddenError, NotFoundError } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import type { DbClient } from '../modules/users/user.repository.js';
import type { WorkspaceAccessContext } from './authorization.types.js';
import type { Permission } from './permissions.js';
import { hasPermission } from './role-permissions.js';

export function createAuthorizationService(prisma: PrismaClient) {
  /**
   * Resolves the authenticated user's active membership for a non-archived workspace.
   * Returns null if the workspace does not exist, is archived, or the user is not a member.
   */
  async function findActiveWorkspaceAccess(
    db: DbClient,
    userId: string,
    workspaceId: string,
  ): Promise<WorkspaceAccessContext | null> {
    const membership = await db.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId,
        workspace: {
          archivedAt: null,
        },
      },
      select: {
        id: true,
        role: true,
        workspace: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    if (!membership) return null;

    return {
      workspaceId: membership.workspace.id,
      workspaceName: membership.workspace.name,
      workspaceSlug: membership.workspace.slug,
      membershipId: membership.id,
      role: membership.role,
    };
  }

  /**
   * Resolves active workspace membership using the root Prisma client, throwing 404
   * (never 403) when absent/archived/unauthorized so workspace existence is never leaked.
   */
  async function resolveWorkspaceAccess(
    userId: string,
    workspaceId: string,
  ): Promise<WorkspaceAccessContext> {
    const access = await findActiveWorkspaceAccess(prisma, userId, workspaceId);
    if (!access) {
      throw new NotFoundError('Workspace not found.');
    }
    return access;
  }

  function assertPermission(role: string | null | undefined, permission: Permission): void {
    if (!hasPermission(role, permission)) {
      throw new ForbiddenError('You do not have permission to perform this action.');
    }
  }

  /**
   * Re-checks both active workspace membership and required permission inside a transaction
   * to prevent concurrent role changes/removals from invalidating an authorization decision.
   */
  async function assertWorkspacePermissionInTx(
    db: DbClient,
    userId: string,
    workspaceId: string,
    permission: Permission,
  ): Promise<WorkspaceAccessContext> {
    const access = await findActiveWorkspaceAccess(db, userId, workspaceId);
    if (!access) {
      throw new NotFoundError('Workspace not found.');
    }
    assertPermission(access.role, permission);
    return access;
  }

  return {
    findActiveWorkspaceAccess,
    resolveWorkspaceAccess,
    assertPermission,
    assertWorkspacePermissionInTx,
  };
}

export type AuthorizationService = ReturnType<typeof createAuthorizationService>;
