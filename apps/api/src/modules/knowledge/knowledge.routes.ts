import type { RequestHandler, Router } from 'express';
import { PERMISSIONS } from '../../authorization/permissions.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { createKnowledgeController } from './knowledge.controller.js';
import type { KnowledgeService } from './knowledge.service.js';

export function registerKnowledgeRoutes(
  router: Router,
  guard: RequestHandler[],
  service: KnowledgeService,
) {
  const base = '/:workspaceId/knowledge';
  const controller = createKnowledgeController(service);
  router.post(
    base + '/documents',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_CREATE),
    controller.create,
  );
  router.post(
    base + '/upload',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_CREATE),
    controller.upload,
  );
  router.get(
    base + '/documents',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_READ),
    controller.list,
  );
  router.get(
    base + '/documents/:documentId',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_READ),
    controller.detail,
  );
  router.get(
    base + '/documents/:documentId/status',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_READ),
    controller.detail,
  );
  router.get(
    base + '/documents/:documentId/versions',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_READ),
    controller.versions,
  );
  router.get(
    base + '/documents/:documentId/versions/:versionId',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_READ),
    controller.version,
  );
  router.get(
    base + '/documents/:documentId/versions/:versionId/chunks',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_READ),
    controller.chunks,
  );
  router.put(
    base + '/documents/:documentId',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_UPDATE),
    controller.replace,
  );
  router.post(
    base + '/documents/:documentId/reindex',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_REINDEX),
    controller.reindex,
  );
  router.post(
    base + '/documents/:documentId/archive',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_ARCHIVE),
    controller.archive,
  );
  router.post(
    base + '/search',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_SEARCH),
    controller.search,
  );
  router.post(
    base + '/incidents/:incidentId/search',
    ...guard,
    requirePermission(PERMISSIONS.KNOWLEDGE_SEARCH),
    requirePermission(PERMISSIONS.INCIDENT_READ),
    controller.incidentSearch,
  );
}
