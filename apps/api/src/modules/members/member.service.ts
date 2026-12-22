import type { AuthorizationService } from '../../authorization/authorization.service.js';
import { PERMISSIONS } from '../../authorization/permissions.js';
import type { WorkspaceRole } from '../../generated/prisma/enums.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '../../lib/errors.js';
import type { PrismaClient } from '../../lib/prisma.js';
import { isDatabaseUnavailableError, isWorkspaceMemberConflict } from '../../lib/prisma-errors.js';
import { buildCursorPage, decodeCursor } from '../../utils/pagination.js';
import { AUDIT_ACTIONS, type AuditService } from '../audit/audit.service.js';
import { normalizeEmail } from '../auth/auth.validation.js';
import { mapWorkspaceMember } from './member.mapper.js';
import type { MemberRepository } from './member.repository.js';
import type { ListMembersQuery } from './member.validation.js';

export interface MemberServiceDeps {
  prisma: PrismaClient;
  memberRepository: MemberRepository;
  authorizationService: AuthorizationService;
  auditService: AuditService;
}

function rethrowIfDbUnavailable(err: unknown): never {
  if (isDatabaseUnavailableError(err)) {
    throw new ServiceUnavailableError('Database service is temporarily unavailable.');
  }
  throw err;
}

export function createMemberService(deps: MemberServiceDeps) {
  const { prisma, memberRepository, authorizationService, auditService } = deps;

  return {
    async listMembers(params: {
      userId: string;
      workspaceId: string;
      query: ListMembersQuery;
      requestId: string;
    }) {
      try {
        const cursor = params.query.cursor ? decodeCursor(params.query.cursor) : undefined;
        const rows = await memberRepository.listByWorkspace(prisma, {
          workspaceId: params.workspaceId,
          limit: params.query.limit,
          cursor,
          role: params.query.role,
          search: params.query.search,
        });
        const page = buildCursorPage(rows, params.query.limit, (r) => r.joinedAt);
        return {
          success: true as const,
          data: page.items.map(mapWorkspaceMember),
          pagination: page.pagination,
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async addMember(params: {
      actorUserId: string;
      workspaceId: string;
      email: string;
      role: WorkspaceRole;
      requestId: string;
    }) {
      const emailNormalized = normalizeEmail(params.email);
      try {
        const created = await prisma.$transaction(async (tx) => {
          const active = await memberRepository.lockActiveWorkspaceForShare(tx, params.workspaceId);
          if (!active) {
            throw new NotFoundError('Workspace not found.');
          }
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.actorUserId,
            params.workspaceId,
            PERMISSIONS.MEMBER_ADD,
          );

          const targetUser = await memberRepository.findEligibleUserByEmail(tx, emailNormalized);
          if (!targetUser) {
            // Generic error avoids exposing whether the account exists vs unverified vs suspended.
            throw new ValidationError(
              'Unable to add member. Ensure the email belongs to an active, verified account.',
            );
          }

          const member = await memberRepository.createMember(tx, {
            workspaceId: params.workspaceId,
            userId: targetUser.id,
            role: params.role,
          });

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.MEMBER_ADDED,
            resourceType: 'workspace_member',
            resourceId: member.id,
            correlationId: params.requestId,
            metadata: { targetUserId: targetUser.id, role: params.role },
          });

          return member;
        });

        return {
          success: true as const,
          data: { member: mapWorkspaceMember(created) },
          requestId: params.requestId,
        };
      } catch (err) {
        if (isWorkspaceMemberConflict(err)) {
          throw new ConflictError(
            'This user is already a member of the workspace.',
            'MEMBER_ALREADY_EXISTS',
          );
        }
        rethrowIfDbUnavailable(err);
      }
    },

    async updateMemberRole(params: {
      actorUserId: string;
      workspaceId: string;
      memberId: string;
      newRole: WorkspaceRole;
      requestId: string;
    }) {
      try {
        const updated = await prisma.$transaction(async (tx) => {
          const active = await memberRepository.lockActiveWorkspaceForShare(tx, params.workspaceId);
          if (!active) {
            throw new NotFoundError('Workspace not found.');
          }

          // Lock all membership rows deterministically to serialize concurrent admin demotions.
          const lockedMembers = await memberRepository.lockWorkspaceMembersForUpdate(
            tx,
            params.workspaceId,
          );
          const actorMember = lockedMembers.find((m) => m.user_id === params.actorUserId);
          if (!actorMember) {
            throw new NotFoundError('Workspace not found.');
          }
          if (actorMember.role !== 'ADMIN') {
            throw new ForbiddenError('You do not have permission to perform this action.');
          }

          const target = lockedMembers.find((m) => m.id === params.memberId);
          if (!target) {
            throw new NotFoundError('Workspace member not found.');
          }

          const adminCount = lockedMembers.filter((m) => m.role === 'ADMIN').length;
          if (target.role === 'ADMIN' && params.newRole !== 'ADMIN' && adminCount <= 1) {
            throw new ConflictError(
              'A workspace must retain at least one ADMIN.',
              'LAST_ADMIN_PROTECTED',
            );
          }

          const member = await memberRepository.updateRole(
            tx,
            params.workspaceId,
            params.memberId,
            params.newRole,
          );

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.MEMBER_ROLE_CHANGED,
            resourceType: 'workspace_member',
            resourceId: member.id,
            correlationId: params.requestId,
            metadata: {
              targetUserId: target.user_id,
              previousRole: target.role,
              newRole: params.newRole,
            },
          });

          return member;
        });

        return {
          success: true as const,
          data: { member: mapWorkspaceMember(updated) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async removeMember(params: {
      actorUserId: string;
      workspaceId: string;
      memberId: string;
      requestId: string;
    }) {
      try {
        await prisma.$transaction(async (tx) => {
          const active = await memberRepository.lockActiveWorkspaceForShare(tx, params.workspaceId);
          if (!active) {
            throw new NotFoundError('Workspace not found.');
          }

          // Lock all membership rows deterministically to serialize concurrent admin removals.
          const lockedMembers = await memberRepository.lockWorkspaceMembersForUpdate(
            tx,
            params.workspaceId,
          );
          const actorMember = lockedMembers.find((m) => m.user_id === params.actorUserId);
          if (!actorMember) {
            throw new NotFoundError('Workspace not found.');
          }
          if (actorMember.role !== 'ADMIN') {
            throw new ForbiddenError('You do not have permission to perform this action.');
          }

          const target = lockedMembers.find((m) => m.id === params.memberId);
          if (!target) {
            throw new NotFoundError('Workspace member not found.');
          }

          const adminCount = lockedMembers.filter((m) => m.role === 'ADMIN').length;
          if (target.role === 'ADMIN' && adminCount <= 1) {
            throw new ConflictError(
              'A workspace must retain at least one ADMIN.',
              'LAST_ADMIN_PROTECTED',
            );
          }

          await memberRepository.deleteMember(tx, params.workspaceId, params.memberId);

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.MEMBER_REMOVED,
            resourceType: 'workspace_member',
            resourceId: target.id,
            correlationId: params.requestId,
            metadata: { targetUserId: target.user_id, previousRole: target.role },
          });
        });

        return {
          success: true as const,
          message: 'Member removed from workspace.',
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },
  };
}

export type MemberService = ReturnType<typeof createMemberService>;
