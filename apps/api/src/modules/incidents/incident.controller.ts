import type { RequestHandler } from 'express';
import type {
  IncidentRuleType,
  IncidentSeverity,
  IncidentStatus,
} from '../../generated/prisma/client.js';
import type { IncidentService } from './incident.service.js';

export function createIncidentController(incidentService: IncidentService) {
  const scopeOf = (req: { params: Record<string, string> }) => ({
    workspaceId: req.params.workspaceId!,
    projectId: req.params.projectId!,
    environmentId: req.params.environmentId!,
  });

  const list: RequestHandler = async (req, res, next) => {
    try {
      const q = req.query as unknown as {
        status?: IncidentStatus;
        severity?: IncidentSeverity;
        serviceId?: string;
        ruleType?: IncidentRuleType;
        limit: number;
      };
      const data = await incidentService.listIncidents(scopeOf(req), q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  const getById: RequestHandler = async (req, res, next) => {
    try {
      const incident = await incidentService.getIncidentById(scopeOf(req), req.params.incidentId!);
      res.json({ success: true, data: { incident } });
    } catch (err) {
      next(err);
    }
  };

  const createManual: RequestHandler = async (req, res, next) => {
    try {
      const body = req.body as {
        serviceId: string;
        title: string;
        description?: string | null;
        severity: IncidentSeverity;
      };
      const incident = await incidentService.createManualIncident(
        scopeOf(req),
        req.auth!.userId,
        body,
        req.requestId,
      );
      res.status(201).json({ success: true, data: { incident } });
    } catch (err) {
      next(err);
    }
  };

  const acknowledge: RequestHandler = async (req, res, next) => {
    try {
      const { expectedVersion, comment } = req.body as {
        expectedVersion?: number;
        comment?: string | null;
      };
      const incident = await incidentService.acknowledge(
        scopeOf(req),
        req.params.incidentId!,
        req.auth!.userId,
        expectedVersion,
        comment,
        req.requestId,
      );
      res.json({ success: true, data: { incident } });
    } catch (err) {
      next(err);
    }
  };

  const investigate: RequestHandler = async (req, res, next) => {
    try {
      const { expectedVersion, comment } = req.body as {
        expectedVersion?: number;
        comment?: string | null;
      };
      const incident = await incidentService.startInvestigation(
        scopeOf(req),
        req.params.incidentId!,
        req.auth!.userId,
        expectedVersion,
        comment,
        req.requestId,
      );
      res.json({ success: true, data: { incident } });
    } catch (err) {
      next(err);
    }
  };

  const resolve: RequestHandler = async (req, res, next) => {
    try {
      const { expectedVersion, comment } = req.body as {
        expectedVersion?: number;
        comment?: string | null;
      };
      const incident = await incidentService.resolveManual(
        scopeOf(req),
        req.params.incidentId!,
        req.auth!.userId,
        expectedVersion,
        comment,
        req.requestId,
      );
      res.json({ success: true, data: { incident } });
    } catch (err) {
      next(err);
    }
  };

  const reopen: RequestHandler = async (req, res, next) => {
    try {
      const { expectedVersion, comment } = req.body as {
        expectedVersion?: number;
        comment?: string | null;
      };
      const incident = await incidentService.reopen(
        scopeOf(req),
        req.params.incidentId!,
        req.auth!.userId,
        expectedVersion,
        comment,
        req.requestId,
      );
      res.json({ success: true, data: { incident } });
    } catch (err) {
      next(err);
    }
  };

  const assign: RequestHandler = async (req, res, next) => {
    try {
      const { assignedToUserId, expectedVersion } = req.body as {
        assignedToUserId: string | null;
        expectedVersion?: number;
      };
      const incident = await incidentService.assign(
        scopeOf(req),
        req.params.incidentId!,
        req.auth!.userId,
        assignedToUserId,
        expectedVersion,
        req.requestId,
      );
      res.json({ success: true, data: { incident } });
    } catch (err) {
      next(err);
    }
  };

  const changeSeverity: RequestHandler = async (req, res, next) => {
    try {
      const { severity, expectedVersion, comment } = req.body as {
        severity: IncidentSeverity;
        expectedVersion?: number;
        comment?: string | null;
      };
      const incident = await incidentService.changeSeverity(
        scopeOf(req),
        req.params.incidentId!,
        req.auth!.userId,
        severity,
        expectedVersion,
        comment,
        req.requestId,
      );
      res.json({ success: true, data: { incident } });
    } catch (err) {
      next(err);
    }
  };

  const addComment: RequestHandler = async (req, res, next) => {
    try {
      const { comment } = req.body as { comment: string };
      const event = await incidentService.addComment(
        scopeOf(req),
        req.params.incidentId!,
        req.auth!.userId,
        comment,
        req.requestId,
      );
      res.status(201).json({ success: true, data: { event } });
    } catch (err) {
      next(err);
    }
  };

  const listRules: RequestHandler = async (req, res, next) => {
    try {
      const { serviceId } = req.query as { serviceId?: string };
      const rules = await incidentService.listRules(scopeOf(req), serviceId);
      res.json({ success: true, data: { rules } });
    } catch (err) {
      next(err);
    }
  };

  const upsertRule: RequestHandler = async (req, res, next) => {
    try {
      const rule = await incidentService.upsertRule(
        scopeOf(req),
        req.auth!.userId,
        req.body as Parameters<IncidentService['upsertRule']>[2],
        req.requestId,
      );
      res.json({ success: true, data: { rule } });
    } catch (err) {
      next(err);
    }
  };

  const evaluateNow: RequestHandler = async (req, res, next) => {
    try {
      const result = await incidentService.evaluateEnvironment(scopeOf(req));
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  return {
    list,
    getById,
    createManual,
    acknowledge,
    investigate,
    resolve,
    reopen,
    assign,
    changeSeverity,
    addComment,
    listRules,
    upsertRule,
    evaluateNow,
  };
}
