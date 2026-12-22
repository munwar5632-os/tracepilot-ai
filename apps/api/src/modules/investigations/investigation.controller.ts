import type { RequestHandler } from 'express';
import { PERMISSIONS } from '../../authorization/permissions.js';
import { hasPermission } from '../../authorization/role-permissions.js';
import { investigationHistoryQuerySchema } from './investigation.validation.js';
import type { InvestigationService } from './investigation.service.js';

export function createInvestigationController(service: InvestigationService) {
  const scopeOf = (req: { params: Record<string, string> }) => ({
    workspaceId: req.params.workspaceId!,
    projectId: req.params.projectId!,
    environmentId: req.params.environmentId!,
  });

  const create: RequestHandler = async (req, res, next) => {
    try {
      const { investigation, deduplicated } = await service.requestInvestigation(
        scopeOf(req),
        req.params.incidentId!,
        req.auth!.userId,
        req.requestId,
      );
      res.status(deduplicated ? 200 : 202).json({
        success: true,
        data: { investigation, deduplicated },
      });
    } catch (err) {
      next(err);
    }
  };

  const list: RequestHandler = async (req, res, next) => {
    try {
      const completedOnly = !hasPermission(
        req.workspaceAccess?.role,
        PERMISSIONS.AI_INVESTIGATION_CREATE,
      );
      const items = await service.listInvestigations(
        scopeOf(req),
        req.params.incidentId!,
        completedOnly,
      );
      const currentFingerprint =
        items.length && !items.some((item) => item.status === 'QUEUED' || item.status === 'RUNNING')
          ? await service.currentFingerprint(scopeOf(req), req.params.incidentId!)
          : null;
      res.json({ success: true, data: { items, currentFingerprint } });
    } catch (err) {
      next(err);
    }
  };

  const getById: RequestHandler = async (req, res, next) => {
    try {
      const completedOnly = !hasPermission(
        req.workspaceAccess?.role,
        PERMISSIONS.AI_INVESTIGATION_CREATE,
      );
      const investigation = await service.getInvestigationById(
        scopeOf(req),
        req.params.incidentId!,
        req.params.investigationId!,
        completedOnly,
      );
      const requestedBy = await service.requesterName(investigation.requestedByUserId);
      res.json({ success: true, data: { investigation, requestedBy } });
    } catch (err) {
      next(err);
    }
  };

  const history: RequestHandler = async (req, res, next) => {
    try {
      const completedOnly = !hasPermission(
        req.workspaceAccess?.role,
        PERMISSIONS.AI_INVESTIGATION_CREATE,
      );
      const items = await service.listHistory(
        scopeOf(req),
        investigationHistoryQuerySchema.parse(req.query),
        completedOnly,
      );
      res.json({ success: true, data: { items } });
    } catch (err) {
      next(err);
    }
  };
  return { create, list, getById, history };
}
