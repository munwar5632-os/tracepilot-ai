import { Router, type RequestHandler } from 'express';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate-request.js';
import { createNotificationController } from './notification.controller.js';
import type { NotificationService } from './notification.service.js';
import {
  listNotificationsQuerySchema,
  notificationIdParamsSchema,
  updateNotificationPreferencesBodySchema,
} from './notification.validation.js';

export function createNotificationRouter(options: {
  notificationService: NotificationService;
  authenticate: RequestHandler;
}): Router {
  const router = Router();
  const controller = createNotificationController(options.notificationService);

  router.use(options.authenticate);

  router.get('/', validateQuery(listNotificationsQuerySchema), controller.list);
  router.get('/preferences', controller.getPreferences);
  router.patch(
    '/preferences',
    validateBody(updateNotificationPreferencesBodySchema),
    controller.updatePreferences,
  );
  router.post('/mark-all-read', controller.markAllRead);
  router.post(
    '/:notificationId/read',
    validateParams(notificationIdParamsSchema),
    controller.markRead,
  );

  return router;
}
