import type { RequestHandler } from 'express';
import type { AuthenticatedCredential, LogService } from './log.service.js';
import type {
  ListLogsQueryInput,
  LogSummaryQueryInput,
  SingleLogEventInput,
} from './log.validation.js';

export function createLogController(logService: LogService) {
  const ingest: RequestHandler = async (req, res, next) => {
    try {
      const credential = res.locals.ingestionCredential as AuthenticatedCredential;
      const body = req.body as { events?: SingleLogEventInput[] } | SingleLogEventInput;
      const events =
        'events' in body && Array.isArray(body.events)
          ? body.events
          : [body as SingleLogEventInput];
      const result = await logService.ingestLogs(credential, events);
      res.status(202).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  };

  const listCredentials: RequestHandler = async (req, res, next) => {
    try {
      const { workspaceId, projectId, environmentId, serviceId } = req.params as Record<
        string,
        string
      >;
      const credentials = await logService.listCredentials({
        workspaceId: workspaceId!,
        projectId: projectId!,
        environmentId: environmentId!,
        serviceId: serviceId!,
      });
      res.json({ success: true, data: { credentials } });
    } catch (err) {
      next(err);
    }
  };

  const createCredential: RequestHandler = async (req, res, next) => {
    try {
      const { workspaceId, projectId, environmentId, serviceId } = req.params as Record<
        string,
        string
      >;
      const actorUserId = req.auth!.userId;
      const { name, scopes } = req.body as { name: string; scopes?: string[] };
      const data = await logService.createCredential(
        {
          workspaceId: workspaceId!,
          projectId: projectId!,
          environmentId: environmentId!,
          serviceId: serviceId!,
        },
        actorUserId,
        name,
        req.requestId,
        scopes,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  const rotateCredential: RequestHandler = async (req, res, next) => {
    try {
      const { workspaceId, projectId, environmentId, serviceId, credentialId } =
        req.params as Record<string, string>;
      const actorUserId = req.auth!.userId;
      const data = await logService.rotateCredential(
        {
          workspaceId: workspaceId!,
          projectId: projectId!,
          environmentId: environmentId!,
          serviceId: serviceId!,
          credentialId: credentialId!,
        },
        actorUserId,
        req.requestId,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  const revokeCredential: RequestHandler = async (req, res, next) => {
    try {
      const { workspaceId, projectId, environmentId, serviceId, credentialId } =
        req.params as Record<string, string>;
      const actorUserId = req.auth!.userId;
      const credential = await logService.revokeCredential(
        {
          workspaceId: workspaceId!,
          projectId: projectId!,
          environmentId: environmentId!,
          serviceId: serviceId!,
          credentialId: credentialId!,
        },
        actorUserId,
        req.requestId,
      );
      res.json({ success: true, data: { credential } });
    } catch (err) {
      next(err);
    }
  };

  const listLogs: RequestHandler = async (req, res, next) => {
    try {
      const { workspaceId, projectId, environmentId } = req.params as Record<string, string>;
      const query = req.query as unknown as ListLogsQueryInput;
      const data = await logService.listLogs(
        {
          workspaceId: workspaceId!,
          projectId: projectId!,
          environmentId: environmentId!,
        },
        query,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  const getLogById: RequestHandler = async (req, res, next) => {
    try {
      const { workspaceId, projectId, environmentId, logId } = req.params as Record<string, string>;
      const log = await logService.getLogById({
        workspaceId: workspaceId!,
        projectId: projectId!,
        environmentId: environmentId!,
        logId: logId!,
      });
      res.json({ success: true, data: { log } });
    } catch (err) {
      next(err);
    }
  };

  const getSummary: RequestHandler = async (req, res, next) => {
    try {
      const { workspaceId, projectId, environmentId } = req.params as Record<string, string>;
      const query = req.query as unknown as LogSummaryQueryInput;
      const data = await logService.getSummaryAndVolume(
        {
          workspaceId: workspaceId!,
          projectId: projectId!,
          environmentId: environmentId!,
        },
        query,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };

  return {
    ingest,
    listCredentials,
    createCredential,
    rotateCredential,
    revokeCredential,
    listLogs,
    getLogById,
    getSummary,
  };
}

export type LogController = ReturnType<typeof createLogController>;
