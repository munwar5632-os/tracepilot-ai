import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { MemberService } from './member.service.js';
import type { AddMemberBody, ListMembersQuery, UpdateMemberRoleBody } from './member.validation.js';

export function createMemberController(memberService: MemberService) {
  return {
    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const result = await memberService.listMembers({
          userId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          query: req.query as unknown as ListMembersQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async add(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const body = req.body as AddMemberBody;
        const result = await memberService.addMember({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          email: body.email,
          role: body.role,
          requestId: req.requestId,
        });
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },

    async updateRole(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const body = req.body as UpdateMemberRoleBody;
        const result = await memberService.updateMemberRole({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          memberId: req.params.memberId!,
          newRole: body.role,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.auth) {
          next(new UnauthorizedError());
          return;
        }
        const result = await memberService.removeMember({
          actorUserId: req.auth.userId,
          workspaceId: req.params.workspaceId!,
          memberId: req.params.memberId!,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
