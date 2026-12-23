import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { NotificationService } from './notification.service.js';
import type { UpdateNotificationPreferencesInput } from './notification.validation.js';

function requireUserId(req: Request): string {
  const userId = req.auth?.userId;
  if (!userId) throw new UnauthorizedError('Authentication required');
  return userId;
}

export function createNotificationController(notificationService: NotificationService) {
  return {
    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = requireUserId(req);
        const query = req.query as unknown as {
          limit: number;
          offset: number;
          unreadOnly?: boolean;
          workspaceId?: string;
        };
        const result = await notificationService.listForUser(userId, {
          limit: query.limit ?? 20,
          offset: query.offset ?? 0,
          unreadOnly: query.unreadOnly,
          workspaceId: query.workspaceId,
        });
        res.status(200).json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async markRead(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = requireUserId(req);
        const notification = await notificationService.markRead(
          userId,
          String(req.params.notificationId),
        );
        res.status(200).json({ success: true, data: { notification } });
      } catch (err) {
        next(err);
      }
    },

    async markAllRead(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = requireUserId(req);
        const workspaceId =
          typeof req.body?.workspaceId === 'string' ? req.body.workspaceId : undefined;
        const result = await notificationService.markAllRead(userId, workspaceId);
        res.status(200).json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async getPreferences(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = requireUserId(req);
        const preferences = await notificationService.getPreferences(userId);
        res.status(200).json({ success: true, data: { preferences } });
      } catch (err) {
        next(err);
      }
    },

    async updatePreferences(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = requireUserId(req);
        const preferences = await notificationService.updatePreferences(
          userId,
          req.body as UpdateNotificationPreferencesInput,
        );
        res.status(200).json({ success: true, data: { preferences } });
      } catch (err) {
        next(err);
      }
    },
  };
}
