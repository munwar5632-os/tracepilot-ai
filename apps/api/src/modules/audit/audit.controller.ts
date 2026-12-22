import type { NextFunction, Request, Response } from 'express';
import type { PrismaClient } from '../../lib/prisma.js';
import type { AuditService } from './audit.service.js';
import type { ListWorkspaceAuditLogsQuery } from './audit.validation.js';

export function createAuditController(prisma: PrismaClient, auditService: AuditService) {
  return {
    async listForWorkspace(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const result = await auditService.listForWorkspace(prisma, {
          workspaceId: req.params.workspaceId!,
          query: req.query as unknown as ListWorkspaceAuditLogsQuery,
          requestId: req.requestId,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}

export type AuditController = ReturnType<typeof createAuditController>;
