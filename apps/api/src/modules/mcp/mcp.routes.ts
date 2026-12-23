import { Router } from 'express';
import { createMcpAuthMiddleware, createMcpController } from './mcp.controller.js';
import type { McpService } from './mcp.service.js';

export function createMcpRouter(options: {
  mcpService: McpService;
  internalApiKey: string;
}): Router {
  const router = Router();
  const controller = createMcpController(options.mcpService);

  router.use(createMcpAuthMiddleware(options.internalApiKey));

  router.post('/tools/list_services', controller.listServices);
  router.post('/tools/get_service_health_history', controller.getServiceHealthHistory);
  router.post('/tools/search_logs', controller.searchLogs);
  router.post('/tools/get_metrics', controller.getMetrics);
  router.post('/tools/get_incident_details', controller.getIncidentDetails);
  router.post('/tools/list_previous_investigations', controller.listPreviousInvestigations);
  router.post('/tools/search_knowledge_base', controller.searchKnowledgeBase);

  return router;
}
