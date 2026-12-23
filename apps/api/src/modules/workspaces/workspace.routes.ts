import { registerAssistantRoutes } from '../assistant/assistant.routes.js';
import type { AssistantService } from '../assistant/assistant.service.js';
import { registerKnowledgeRoutes } from '../knowledge/knowledge.routes.js';
import type { KnowledgeService } from '../knowledge/knowledge.service.js';
import { Router, type RequestHandler } from 'express';
import { PERMISSIONS } from '../../authorization/permissions.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { requireVerifiedEmail } from '../../middleware/require-verified-email.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate-request.js';
import type { AuditController } from '../audit/audit.controller.js';
import { listWorkspaceAuditLogsQuerySchema } from '../audit/audit.validation.js';
import { createEnvironmentController } from '../environments/environment.controller.js';
import type { EnvironmentService } from '../environments/environment.service.js';
import {
  createEnvironmentBodySchema,
  environmentParamsSchema,
  listEnvironmentsQuerySchema,
  updateEnvironmentBodySchema,
} from '../environments/environment.validation.js';
import { createMemberController } from '../members/member.controller.js';
import type { MemberService } from '../members/member.service.js';
import {
  addMemberBodySchema,
  listMembersQuerySchema,
  memberParamsSchema,
  updateMemberRoleBodySchema,
} from '../members/member.validation.js';
import { createHealthCheckController } from '../health-checks/health-check.controller.js';
import type { HealthCheckService } from '../health-checks/health-check.service.js';
import { createIncidentController } from '../incidents/incident.controller.js';
import type { IncidentService } from '../incidents/incident.service.js';
import { createInvestigationController } from '../investigations/investigation.controller.js';
import type { InvestigationService } from '../investigations/investigation.service.js';
import {
  investigationDetailParamsSchema,
  investigationHistoryQuerySchema,
  investigationIncidentParamsSchema,
} from '../investigations/investigation.validation.js';
import {
  addIncidentCommentBodySchema,
  assignIncidentBodySchema,
  changeSeverityBodySchema,
  createManualIncidentBodySchema,
  getRulesQuerySchema,
  incidentEnvironmentParamsSchema,
  incidentParamsSchema,
  listIncidentsQuerySchema,
  transitionIncidentBodySchema,
  upsertIncidentRuleBodySchema,
} from '../incidents/incident.validation.js';
import { createLogController } from '../logs/log.controller.js';
import type { LogService } from '../logs/log.service.js';
import { createMetricsController } from '../metrics/metrics.controller.js';
import type { MetricsService } from '../metrics/metrics.service.js';
import {
  metricsEnvironmentParamsSchema,
  metricsQuerySchema,
  metricsServiceParamsSchema,
} from '../metrics/metrics.validation.js';
import {
  createCredentialBodySchema,
  credentialParamsSchema,
  credentialServiceParamsSchema,
  listLogsQuerySchema,
  logDetailParamsSchema,
  logEnvironmentParamsSchema,
  logSummaryQuerySchema,
} from '../logs/log.validation.js';
import {
  checkNowBodySchema,
  listHealthChecksQuerySchema,
  statisticsQuerySchema,
  timeSeriesQuerySchema,
} from '../health-checks/health-check.validation.js';
import { createServiceController } from '../services/service.controller.js';
import type { ServiceService } from '../services/service.service.js';
import {
  createServiceBodySchema,
  listServicesQuerySchema,
  serviceEnvironmentParamsSchema,
  serviceParamsSchema,
  updateServiceBodySchema,
} from '../services/service.validation.js';
import { createProjectController } from '../projects/project.controller.js';
import type { ProjectService } from '../projects/project.service.js';
import {
  createProjectBodySchema,
  listProjectsQuerySchema,
  projectParamsSchema,
  updateProjectBodySchema,
} from '../projects/project.validation.js';
import { createWorkspaceController } from './workspace.controller.js';
import type { WorkspaceService } from './workspace.service.js';
import {
  createWorkspaceBodySchema,
  listWorkspacesQuerySchema,
  updateWorkspaceBodySchema,
  workspaceIdParamsSchema,
} from './workspace.validation.js';

export interface CreateWorkspaceRouterOptions {
  workspaceService: WorkspaceService;
  memberService: MemberService;
  projectService: ProjectService;
  environmentService: EnvironmentService;
  serviceService?: ServiceService;
  healthCheckService?: HealthCheckService;
  logService?: LogService;
  metricsService?: MetricsService;
  incidentService?: IncidentService;
  investigationService?: InvestigationService;
  assistantService?: AssistantService;
  knowledgeService?: KnowledgeService;
  auditController: AuditController;
  authenticate: RequestHandler;
  requireWorkspaceAccess: RequestHandler;
  rateLimiter?: RequestHandler;
  manualCheckRateLimiter?: RequestHandler;
}

const noop: RequestHandler = (_req, _res, next) => next();

export function createWorkspaceRouter(options: CreateWorkspaceRouterOptions): Router {
  const router = Router();
  const limit = options.rateLimiter ?? noop;
  const authGuard = [limit, options.authenticate, requireVerifiedEmail];
  const wsGuard = [...authGuard, options.requireWorkspaceAccess];

  const workspaceController = createWorkspaceController(options.workspaceService);
  const memberController = createMemberController(options.memberService);
  const projectController = createProjectController(options.projectService);
  const environmentController = createEnvironmentController(options.environmentService);

  if (options.knowledgeService) registerKnowledgeRoutes(router, wsGuard, options.knowledgeService);
  // --- Workspaces ---
  router.get('/', ...authGuard, validateQuery(listWorkspacesQuerySchema), workspaceController.list);
  router.post(
    '/',
    ...authGuard,
    validateBody(createWorkspaceBodySchema),
    workspaceController.create,
  );
  router.get(
    '/:workspaceId',
    ...wsGuard,
    requirePermission(PERMISSIONS.WORKSPACE_READ),
    workspaceController.getById,
  );
  router.patch(
    '/:workspaceId',
    ...wsGuard,
    requirePermission(PERMISSIONS.WORKSPACE_UPDATE),
    validateBody(updateWorkspaceBodySchema),
    workspaceController.update,
  );
  router.post(
    '/:workspaceId/archive',
    ...wsGuard,
    requirePermission(PERMISSIONS.WORKSPACE_ARCHIVE),
    workspaceController.archive,
  );

  // --- Members ---
  router.get(
    '/:workspaceId/members',
    ...wsGuard,
    requirePermission(PERMISSIONS.MEMBER_READ),
    validateQuery(listMembersQuerySchema),
    memberController.list,
  );
  router.post(
    '/:workspaceId/members',
    ...wsGuard,
    requirePermission(PERMISSIONS.MEMBER_ADD),
    validateBody(addMemberBodySchema),
    memberController.add,
  );
  router.patch(
    '/:workspaceId/members/:memberId',
    ...wsGuard,
    requirePermission(PERMISSIONS.MEMBER_UPDATE_ROLE),
    validateParams(memberParamsSchema),
    validateBody(updateMemberRoleBodySchema),
    memberController.updateRole,
  );
  router.delete(
    '/:workspaceId/members/:memberId',
    ...wsGuard,
    requirePermission(PERMISSIONS.MEMBER_REMOVE),
    validateParams(memberParamsSchema),
    memberController.remove,
  );

  // --- Projects ---
  router.get(
    '/:workspaceId/projects',
    ...wsGuard,
    requirePermission(PERMISSIONS.PROJECT_READ),
    validateQuery(listProjectsQuerySchema),
    projectController.list,
  );
  router.post(
    '/:workspaceId/projects',
    ...wsGuard,
    requirePermission(PERMISSIONS.PROJECT_CREATE),
    validateBody(createProjectBodySchema),
    projectController.create,
  );
  router.get(
    '/:workspaceId/projects/:projectId',
    ...wsGuard,
    requirePermission(PERMISSIONS.PROJECT_READ),
    validateParams(projectParamsSchema),
    projectController.getById,
  );
  router.patch(
    '/:workspaceId/projects/:projectId',
    ...wsGuard,
    requirePermission(PERMISSIONS.PROJECT_UPDATE),
    validateParams(projectParamsSchema),
    validateBody(updateProjectBodySchema),
    projectController.update,
  );
  router.post(
    '/:workspaceId/projects/:projectId/archive',
    ...wsGuard,
    requirePermission(PERMISSIONS.PROJECT_ARCHIVE),
    validateParams(projectParamsSchema),
    projectController.archive,
  );

  // --- Environments ---
  router.get(
    '/:workspaceId/projects/:projectId/environments',
    ...wsGuard,
    requirePermission(PERMISSIONS.ENVIRONMENT_READ),
    validateParams(projectParamsSchema),
    validateQuery(listEnvironmentsQuerySchema),
    environmentController.list,
  );
  router.post(
    '/:workspaceId/projects/:projectId/environments',
    ...wsGuard,
    requirePermission(PERMISSIONS.ENVIRONMENT_CREATE),
    validateParams(projectParamsSchema),
    validateBody(createEnvironmentBodySchema),
    environmentController.create,
  );
  router.get(
    '/:workspaceId/projects/:projectId/environments/:environmentId',
    ...wsGuard,
    requirePermission(PERMISSIONS.ENVIRONMENT_READ),
    validateParams(environmentParamsSchema),
    environmentController.getById,
  );
  router.patch(
    '/:workspaceId/projects/:projectId/environments/:environmentId',
    ...wsGuard,
    requirePermission(PERMISSIONS.ENVIRONMENT_UPDATE),
    validateParams(environmentParamsSchema),
    validateBody(updateEnvironmentBodySchema),
    environmentController.update,
  );
  router.delete(
    '/:workspaceId/projects/:projectId/environments/:environmentId',
    ...wsGuard,
    requirePermission(PERMISSIONS.ENVIRONMENT_DELETE),
    validateParams(environmentParamsSchema),
    environmentController.remove,
  );

  // --- Monitored Services & Health Checks (Phase 4A) ---
  if (options.serviceService) {
    const serviceController = createServiceController(options.serviceService);
    const serviceBase = '/:workspaceId/projects/:projectId/environments/:environmentId/services';

    router.get(
      serviceBase,
      ...wsGuard,
      requirePermission(PERMISSIONS.SERVICE_READ),
      validateParams(serviceEnvironmentParamsSchema),
      validateQuery(listServicesQuerySchema),
      serviceController.list,
    );
    router.post(
      serviceBase,
      ...wsGuard,
      requirePermission(PERMISSIONS.SERVICE_CREATE),
      validateParams(serviceEnvironmentParamsSchema),
      validateBody(createServiceBodySchema),
      serviceController.create,
    );
    router.get(
      `${serviceBase}/:serviceId`,
      ...wsGuard,
      requirePermission(PERMISSIONS.SERVICE_READ),
      validateParams(serviceParamsSchema),
      serviceController.getById,
    );
    router.patch(
      `${serviceBase}/:serviceId`,
      ...wsGuard,
      requirePermission(PERMISSIONS.SERVICE_UPDATE),
      validateParams(serviceParamsSchema),
      validateBody(updateServiceBodySchema),
      serviceController.update,
    );
    router.post(
      `${serviceBase}/:serviceId/pause`,
      ...wsGuard,
      requirePermission(PERMISSIONS.SERVICE_PAUSE),
      validateParams(serviceParamsSchema),
      serviceController.pause,
    );
    router.post(
      `${serviceBase}/:serviceId/resume`,
      ...wsGuard,
      requirePermission(PERMISSIONS.SERVICE_RESUME),
      validateParams(serviceParamsSchema),
      serviceController.resume,
    );
    router.post(
      `${serviceBase}/:serviceId/archive`,
      ...wsGuard,
      requirePermission(PERMISSIONS.SERVICE_ARCHIVE),
      validateParams(serviceParamsSchema),
      serviceController.archive,
    );

    router.get(
      '/:workspaceId/projects/:projectId/environments/:environmentId/monitoring/approved-targets',
      ...wsGuard,
      requirePermission(PERMISSIONS.SERVICE_CREATE),
      validateParams(serviceEnvironmentParamsSchema),
      serviceController.getApprovedTargets,
    );

    if (options.healthCheckService) {
      const healthCheckController = createHealthCheckController(options.healthCheckService);
      const checkLimiter = options.manualCheckRateLimiter ?? noop;

      router.post(
        `${serviceBase}/:serviceId/check-now`,
        ...wsGuard,
        checkLimiter,
        requirePermission(PERMISSIONS.SERVICE_CHECK),
        validateParams(serviceParamsSchema),
        validateBody(checkNowBodySchema),
        healthCheckController.checkNow,
      );
      router.get(
        `${serviceBase}/:serviceId/checks`,
        ...wsGuard,
        requirePermission(PERMISSIONS.HEALTH_HISTORY_READ),
        validateParams(serviceParamsSchema),
        validateQuery(listHealthChecksQuerySchema),
        healthCheckController.listChecks,
      );
      router.get(
        `${serviceBase}/:serviceId/health-summary`,
        ...wsGuard,
        requirePermission(PERMISSIONS.HEALTH_HISTORY_READ),
        validateParams(serviceParamsSchema),
        healthCheckController.getHealthSummary,
      );
      router.get(
        `${serviceBase}/:serviceId/statistics`,
        ...wsGuard,
        requirePermission(PERMISSIONS.HEALTH_HISTORY_READ),
        validateParams(serviceParamsSchema),
        validateQuery(statisticsQuerySchema),
        healthCheckController.getStatistics,
      );
      router.get(
        `${serviceBase}/:serviceId/timeseries`,
        ...wsGuard,
        requirePermission(PERMISSIONS.HEALTH_HISTORY_READ),
        validateParams(serviceParamsSchema),
        validateQuery(timeSeriesQuerySchema),
        healthCheckController.getTimeSeries,
      );
      router.get(
        `${serviceBase}/:serviceId/latest-check`,
        ...wsGuard,
        requirePermission(PERMISSIONS.HEALTH_HISTORY_READ),
        validateParams(serviceParamsSchema),
        healthCheckController.getLatestCheck,
      );

      const envMonitoringBase =
        '/:workspaceId/projects/:projectId/environments/:environmentId/monitoring';
      router.get(
        `${envMonitoringBase}/overview`,
        ...wsGuard,
        requirePermission(PERMISSIONS.HEALTH_HISTORY_READ),
        validateParams(serviceEnvironmentParamsSchema),
        validateQuery(statisticsQuerySchema),
        healthCheckController.getEnvironmentOverview,
      );
      router.get(
        `${envMonitoringBase}/timeseries`,
        ...wsGuard,
        requirePermission(PERMISSIONS.HEALTH_HISTORY_READ),
        validateParams(serviceEnvironmentParamsSchema),
        validateQuery(timeSeriesQuerySchema),
        healthCheckController.getEnvironmentTimeSeries,
      );
    }

    // --- Structured Logs & Ingestion Credentials (Phase 5) ---
    if (options.logService) {
      const logController = createLogController(options.logService);
      const credBase = `${serviceBase}/:serviceId/ingestion-credentials`;
      const logsBase = '/:workspaceId/projects/:projectId/environments/:environmentId/logs';

      router.get(
        credBase,
        ...wsGuard,
        requirePermission(PERMISSIONS.INGESTION_CREDENTIAL_READ),
        validateParams(credentialServiceParamsSchema),
        logController.listCredentials,
      );
      router.post(
        credBase,
        ...wsGuard,
        requirePermission(PERMISSIONS.INGESTION_CREDENTIAL_MANAGE),
        validateParams(credentialServiceParamsSchema),
        validateBody(createCredentialBodySchema),
        logController.createCredential,
      );
      router.post(
        `${credBase}/:credentialId/rotate`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INGESTION_CREDENTIAL_MANAGE),
        validateParams(credentialParamsSchema),
        logController.rotateCredential,
      );
      router.post(
        `${credBase}/:credentialId/revoke`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INGESTION_CREDENTIAL_MANAGE),
        validateParams(credentialParamsSchema),
        logController.revokeCredential,
      );

      router.get(
        logsBase,
        ...wsGuard,
        requirePermission(PERMISSIONS.LOG_READ),
        validateParams(logEnvironmentParamsSchema),
        validateQuery(listLogsQuerySchema),
        logController.listLogs,
      );
      router.get(
        `${logsBase}/summary`,
        ...wsGuard,
        requirePermission(PERMISSIONS.LOG_READ),
        validateParams(logEnvironmentParamsSchema),
        validateQuery(logSummaryQuerySchema),
        logController.getSummary,
      );
      router.get(
        `${logsBase}/:logId`,
        ...wsGuard,
        requirePermission(PERMISSIONS.LOG_READ),
        validateParams(logDetailParamsSchema),
        logController.getLogById,
      );
    }

    // --- Application Metrics & Analytics (Phase 6) ---
    if (options.metricsService) {
      const metricsController = createMetricsController(options.metricsService);
      const metricsBase = '/:workspaceId/projects/:projectId/environments/:environmentId/metrics';

      router.get(
        `${metricsBase}/overview`,
        ...wsGuard,
        requirePermission(PERMISSIONS.METRIC_READ),
        validateParams(metricsEnvironmentParamsSchema),
        validateQuery(metricsQuerySchema),
        metricsController.getOverview,
      );
      router.get(
        `${serviceBase}/:serviceId/metrics`,
        ...wsGuard,
        requirePermission(PERMISSIONS.METRIC_READ),
        validateParams(metricsServiceParamsSchema),
        validateQuery(metricsQuerySchema),
        metricsController.getServiceMetrics,
      );
    }

    // --- Deterministic Incident Detection & Management (Phase 7) ---
    if (options.incidentService) {
      const incidentController = createIncidentController(options.incidentService);
      const incidentsBase =
        '/:workspaceId/projects/:projectId/environments/:environmentId/incidents';
      const rulesBase =
        '/:workspaceId/projects/:projectId/environments/:environmentId/incident-rules';

      router.get(
        incidentsBase,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_READ),
        validateParams(incidentEnvironmentParamsSchema),
        validateQuery(listIncidentsQuerySchema),
        incidentController.list,
      );
      router.post(
        incidentsBase,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_MANAGE),
        validateParams(incidentEnvironmentParamsSchema),
        validateBody(createManualIncidentBodySchema),
        incidentController.createManual,
      );
      router.post(
        `${incidentsBase}/evaluate`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_RULE_MANAGE),
        validateParams(incidentEnvironmentParamsSchema),
        incidentController.evaluateNow,
      );
      router.get(
        `${incidentsBase}/:incidentId`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_READ),
        validateParams(incidentParamsSchema),
        incidentController.getById,
      );
      router.post(
        `${incidentsBase}/:incidentId/acknowledge`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_MANAGE),
        validateParams(incidentParamsSchema),
        validateBody(transitionIncidentBodySchema),
        incidentController.acknowledge,
      );
      router.post(
        `${incidentsBase}/:incidentId/investigate`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_MANAGE),
        validateParams(incidentParamsSchema),
        validateBody(transitionIncidentBodySchema),
        incidentController.investigate,
      );
      router.post(
        `${incidentsBase}/:incidentId/resolve`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_MANAGE),
        validateParams(incidentParamsSchema),
        validateBody(transitionIncidentBodySchema),
        incidentController.resolve,
      );
      router.post(
        `${incidentsBase}/:incidentId/reopen`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_MANAGE),
        validateParams(incidentParamsSchema),
        validateBody(transitionIncidentBodySchema),
        incidentController.reopen,
      );
      router.patch(
        `${incidentsBase}/:incidentId/assign`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_MANAGE),
        validateParams(incidentParamsSchema),
        validateBody(assignIncidentBodySchema),
        incidentController.assign,
      );
      router.patch(
        `${incidentsBase}/:incidentId/severity`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_MANAGE),
        validateParams(incidentParamsSchema),
        validateBody(changeSeverityBodySchema),
        incidentController.changeSeverity,
      );
      router.post(
        `${incidentsBase}/:incidentId/comments`,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_MANAGE),
        validateParams(incidentParamsSchema),
        validateBody(addIncidentCommentBodySchema),
        incidentController.addComment,
      );

      router.get(
        rulesBase,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_READ),
        validateParams(incidentEnvironmentParamsSchema),
        validateQuery(getRulesQuerySchema),
        incidentController.listRules,
      );
      router.put(
        rulesBase,
        ...wsGuard,
        requirePermission(PERMISSIONS.INCIDENT_RULE_MANAGE),
        validateParams(incidentEnvironmentParamsSchema),
        validateBody(upsertIncidentRuleBodySchema),
        incidentController.upsertRule,
      );
    }

    if (options.investigationService) {
      const invController = createInvestigationController(options.investigationService);
      const invBase =
        '/:workspaceId/projects/:projectId/environments/:environmentId/incidents/:incidentId/investigations';

      router.get(
        '/:workspaceId/projects/:projectId/environments/:environmentId/investigations',
        ...wsGuard,
        requirePermission(PERMISSIONS.AI_INVESTIGATION_READ),
        validateParams(incidentEnvironmentParamsSchema),
        validateQuery(investigationHistoryQuerySchema),
        invController.history,
      );
      router.post(
        invBase,
        ...wsGuard,
        requirePermission(PERMISSIONS.AI_INVESTIGATION_CREATE),
        validateParams(investigationIncidentParamsSchema),
        invController.create,
      );
      router.get(
        invBase,
        ...wsGuard,
        requirePermission(PERMISSIONS.AI_INVESTIGATION_READ),
        validateParams(investigationIncidentParamsSchema),
        invController.list,
      );
      router.get(
        `${invBase}/:investigationId`,
        ...wsGuard,
        requirePermission(PERMISSIONS.AI_INVESTIGATION_READ),
        validateParams(investigationDetailParamsSchema),
        invController.getById,
      );
    }
  }

  if (options.assistantService) {
    registerAssistantRoutes(router, options.assistantService, wsGuard);
  }

  // --- Audit Logs (read-only, ADMIN only) ---
  router.get(
    '/:workspaceId/audit-logs',
    ...wsGuard,
    requirePermission(PERMISSIONS.AUDIT_LOG_READ),
    validateParams(workspaceIdParamsSchema),
    validateQuery(listWorkspaceAuditLogsQuerySchema),
    options.auditController.listForWorkspace,
  );

  return router;
}
