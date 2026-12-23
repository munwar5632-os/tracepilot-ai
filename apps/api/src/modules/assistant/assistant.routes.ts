import type { RequestHandler, Router } from 'express';
import { PERMISSIONS } from '../../authorization/permissions.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate-request.js';
import { createAssistantController } from './assistant.controller.js';
import type { AssistantService } from './assistant.service.js';
import {
  assistantConversationParamsSchema,
  assistantEnvironmentParamsSchema,
  createConversationBodySchema,
  listConversationsQuerySchema,
  renameConversationBodySchema,
  sendMessageBodySchema,
} from './assistant.validation.js';

export function registerAssistantRoutes(
  router: Router,
  assistantService: AssistantService,
  wsGuard: RequestHandler[],
): void {
  const controller = createAssistantController(assistantService);
  const envBase = '/:workspaceId/projects/:projectId/environments/:environmentId/assistant';

  router.get(
    `${envBase}/conversations`,
    ...wsGuard,
    validateParams(assistantEnvironmentParamsSchema),
    requirePermission(PERMISSIONS.AI_INVESTIGATION_READ),
    validateQuery(listConversationsQuerySchema),
    controller.listConversations,
  );

  router.post(
    `${envBase}/conversations`,
    ...wsGuard,
    validateParams(assistantEnvironmentParamsSchema),
    requirePermission(PERMISSIONS.AI_INVESTIGATION_CREATE),
    validateBody(createConversationBodySchema),
    controller.createConversation,
  );

  router.get(
    `${envBase}/conversations/:conversationId`,
    ...wsGuard,
    validateParams(assistantConversationParamsSchema),
    requirePermission(PERMISSIONS.AI_INVESTIGATION_READ),
    controller.getConversation,
  );

  router.patch(
    `${envBase}/conversations/:conversationId`,
    ...wsGuard,
    validateParams(assistantConversationParamsSchema),
    requirePermission(PERMISSIONS.AI_INVESTIGATION_CREATE),
    validateBody(renameConversationBodySchema),
    controller.renameConversation,
  );

  router.delete(
    `${envBase}/conversations/:conversationId`,
    ...wsGuard,
    validateParams(assistantConversationParamsSchema),
    requirePermission(PERMISSIONS.AI_INVESTIGATION_CREATE),
    controller.archiveConversation,
  );

  router.post(
    `${envBase}/conversations/:conversationId/messages`,
    ...wsGuard,
    validateParams(assistantConversationParamsSchema),
    requirePermission(PERMISSIONS.AI_INVESTIGATION_CREATE),
    validateBody(sendMessageBodySchema),
    controller.sendMessage,
  );

  router.post(
    `${envBase}/conversations/:conversationId/cancel`,
    ...wsGuard,
    validateParams(assistantConversationParamsSchema),
    requirePermission(PERMISSIONS.AI_INVESTIGATION_CREATE),
    controller.cancelMessage,
  );
}
