import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { AssistantService } from './assistant.service.js';
import type { AssistantScope } from './assistant.validation.js';

function requireUserId(req: Request): string {
  const userId = req.auth?.userId;
  if (!userId) throw new UnauthorizedError('Authentication required');
  return userId;
}

function getScope(req: Request): AssistantScope {
  return {
    workspaceId: String(req.params.workspaceId),
    projectId: String(req.params.projectId),
    environmentId: String(req.params.environmentId),
  };
}

function getCorrelationId(req: Request): string | undefined {
  return typeof req.requestId === 'string' ? req.requestId : undefined;
}

export function createAssistantController(assistantService: AssistantService) {
  return {
    async listConversations(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const query = req.query as unknown as {
          limit: number;
          incidentId?: string;
          includeArchived?: boolean;
        };
        const items = await assistantService.listConversations(getScope(req), {
          limit: query.limit ?? 30,
          incidentId: query.incidentId,
          includeArchived: query.includeArchived,
        });
        res.status(200).json({ success: true, data: { conversations: items } });
      } catch (err) {
        next(err);
      }
    },

    async createConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = requireUserId(req);
        const body = req.body as { title?: string; incidentId?: string };
        const conversation = await assistantService.createConversation(
          getScope(req),
          userId,
          body,
          getCorrelationId(req),
        );
        res.status(201).json({ success: true, data: { conversation } });
      } catch (err) {
        next(err);
      }
    },

    async getConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const conversation = await assistantService.getConversation(
          getScope(req),
          String(req.params.conversationId),
        );
        res.status(200).json({ success: true, data: { conversation } });
      } catch (err) {
        next(err);
      }
    },

    async renameConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const body = req.body as { title: string };
        const conversation = await assistantService.renameConversation(
          getScope(req),
          String(req.params.conversationId),
          body.title,
        );
        res.status(200).json({ success: true, data: { conversation } });
      } catch (err) {
        next(err);
      }
    },

    async archiveConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = requireUserId(req);
        const result = await assistantService.archiveConversation(
          getScope(req),
          String(req.params.conversationId),
          userId,
          getCorrelationId(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async sendMessage(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = requireUserId(req);
        const body = req.body as { content: string };
        const result = await assistantService.sendMessage(
          getScope(req),
          String(req.params.conversationId),
          userId,
          body.content,
          getCorrelationId(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    cancelMessage(req: Request, res: Response): void {
      const result = assistantService.cancelInFlight(
        getScope(req),
        String(req.params.conversationId),
      );
      res.status(200).json({ success: true, data: result });
    },
  };
}
