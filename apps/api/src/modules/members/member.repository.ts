import type { Prisma } from '../../generated/prisma/client.js';
import type { WorkspaceRole } from '../../generated/prisma/enums.js';
import type { DbClient } from '../users/user.repository.js';

interface LockedMemberRow {
  id: string;
  user_id: string;
  role: WorkspaceRole;
}

interface LockedWorkspaceRow {
  id: string;
  archived_at: Date | null;
}

const memberSelect = {
  id: true,
  workspaceId: true,
  userId: true,
  role: true,
  joinedAt: true,
  updatedAt: true,
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
    },
  },
} satisfies Prisma.WorkspaceMemberSelect;

export function createMemberRepository() {
  return {
    async listByWorkspace(
      db: DbClient,
      params: {
        workspaceId: string;
        limit: number;
        cursor?: { timestamp: Date; id: string };
        role?: WorkspaceRole;
        search?: string;
      },
    ) {
      const where: Prisma.WorkspaceMemberWhereInput = {
        workspaceId: params.workspaceId,
        workspace: { archivedAt: null },
        ...(params.role ? { role: params.role } : {}),
        ...(params.search
          ? {
              user: {
                OR: [
                  { fullName: { contains: params.search, mode: 'insensitive' } },
                  { emailNormalized: { contains: params.search.toLowerCase() } },
                ],
              },
            }
          : {}),
      };

      if (params.cursor) {
        where.AND = [
          {
            OR: [
              { joinedAt: { gt: params.cursor.timestamp } },
              {
                AND: [{ joinedAt: params.cursor.timestamp }, { id: { gt: params.cursor.id } }],
              },
            ],
          },
        ];
      }

      return db.workspaceMember.findMany({
        where,
        take: params.limit + 1,
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
        select: memberSelect,
      });
    },

    async findEligibleUserByEmail(db: DbClient, emailNormalized: string) {
      return db.user.findFirst({
        where: {
          emailNormalized,
          status: 'ACTIVE',
          emailVerifiedAt: { not: null },
        },
        select: {
          id: true,
          fullName: true,
          email: true,
        },
      });
    },

    async createMember(
      db: DbClient,
      params: { workspaceId: string; userId: string; role: WorkspaceRole },
    ) {
      return db.workspaceMember.create({
        data: {
          workspaceId: params.workspaceId,
          userId: params.userId,
          role: params.role,
        },
        select: memberSelect,
      });
    },

    /**
     * Locks the workspace row (FOR SHARE) to prevent concurrent archive races.
     */
    async lockActiveWorkspaceForShare(db: DbClient, workspaceId: string): Promise<boolean> {
      const rows = await db.$queryRaw<LockedWorkspaceRow[]>`
        SELECT id, archived_at
        FROM workspaces
        WHERE id = ${workspaceId}::uuid
        FOR SHARE
      `;
      const row = rows[0];
      return Boolean(row && row.archived_at === null);
    },

    /**
     * Locks ALL membership rows for a workspace in deterministic ID order (FOR UPDATE).
     * Serializes concurrent admin removals/demotions and prevents deadlocks.
     */
    async lockWorkspaceMembersForUpdate(
      db: DbClient,
      workspaceId: string,
    ): Promise<LockedMemberRow[]> {
      return db.$queryRaw<LockedMemberRow[]>`
        SELECT id, user_id, role
        FROM workspace_members
        WHERE workspace_id = ${workspaceId}::uuid
        ORDER BY id ASC
        FOR UPDATE
      `;
    },

    async updateRole(db: DbClient, workspaceId: string, memberId: string, role: WorkspaceRole) {
      return db.workspaceMember.update({
        where: { id: memberId, workspaceId },
        data: { role },
        select: memberSelect,
      });
    },

    async deleteMember(db: DbClient, workspaceId: string, memberId: string) {
      return db.workspaceMember.deleteMany({
        where: { id: memberId, workspaceId },
      });
    },
  };
}

export type MemberRepository = ReturnType<typeof createMemberRepository>;
