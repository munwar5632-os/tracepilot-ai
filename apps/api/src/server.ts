import { ValidationError } from './lib/errors.js';
import http from 'node:http';
import { createApp } from './app.js';
import { createDatabaseClient } from './config/database.js';
import { getEnv } from './config/env.js';
import { createLogger } from './config/logger.js';
import { createRedisClient } from './config/redis.js';
import { createAuthorizationService } from './authorization/authorization.service.js';
import { createJwtService } from './lib/jwt.js';
import { createAuthenticateMiddleware } from './middleware/authenticate.js';
import { createCsrfProtection } from './middleware/csrf-protection.js';
import { createRequireWorkspaceAccess } from './middleware/require-workspace-access.js';
import {
  createAccountActionLimiter,
  createAccountFailureLimiter,
  createIpRateLimiter,
  createRedisCounterStore,
} from './middleware/rate-limit.js';
import {
  createAssistantService,
  createDefaultAssistantClient,
} from './modules/assistant/assistant.service.js';
import { createAuditController } from './modules/audit/audit.controller.js';
import { createAuditRepository } from './modules/audit/audit.repository.js';
import { createAuditService } from './modules/audit/audit.service.js';
import { createAuthRepository } from './modules/auth/auth.repository.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createEmailVerificationRepository } from './modules/email-verification/email-verification.repository.js';
import { createEmailVerificationService } from './modules/email-verification/email-verification.service.js';
import { createEnvironmentRepository } from './modules/environments/environment.repository.js';
import { createEnvironmentService } from './modules/environments/environment.service.js';
import { createAiServiceChecker } from './modules/health/health.service.js';
import { createMemberRepository } from './modules/members/member.repository.js';
import { createMemberService } from './modules/members/member.service.js';
import { createEmailDeliveryRepository } from './modules/notifications/email-delivery.repository.js';
import { createEmailQueueProducer } from './modules/notifications/email-queue.producer.js';
import { createNotificationRouter } from './modules/notifications/notification.routes.js';
import { createNotificationService } from './modules/notifications/notification.service.js';
import { createPasswordResetRepository } from './modules/password-reset/password-reset.repository.js';
import { createPasswordResetService } from './modules/password-reset/password-reset.service.js';
import { createHealthCheckRepository } from './modules/health-checks/health-check.repository.js';
import { createHealthCheckService } from './modules/health-checks/health-check.service.js';
import { createServiceRepository } from './modules/services/service.repository.js';
import { createMonitoringEventPublisher } from './realtime/realtime.publisher.js';
import { createLogEventPublisher } from './realtime/log-event.publisher.js';
import { attachMonitoringRealtimeServer } from './realtime/realtime.server.js';
import { createKnowledgeService } from './modules/knowledge/knowledge.service.js';
import { sanitizeKnowledgeText } from './modules/knowledge/knowledge.text.js';
import { Queue, UnrecoverableError, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { investigationJobSchema } from './modules/investigations/investigation.validation.js';
import { createDefaultAnalyzeClient } from './modules/investigations/investigation.service.js';
import { createIncidentService } from './modules/incidents/incident.service.js';
import { createInvestigationService } from './modules/investigations/investigation.service.js';
import { createLogRepository } from './modules/logs/log.repository.js';
import { createIngestRouter } from './modules/logs/log.routes.js';
import { createLogService } from './modules/logs/log.service.js';
import { createMcpRouter } from './modules/mcp/mcp.routes.js';
import { createMcpService } from './modules/mcp/mcp.service.js';
import { createMetricsRepository } from './modules/metrics/metrics.repository.js';
import {
  createMetricEventPublisher,
  createMetricsService,
} from './modules/metrics/metrics.service.js';
import { createServiceService } from './modules/services/service.service.js';
import { createProjectRepository } from './modules/projects/project.repository.js';
import { createProjectService } from './modules/projects/project.service.js';
import { createSessionRepository } from './modules/sessions/session.repository.js';
import { createSessionService } from './modules/sessions/session.service.js';
import { createUserRepository } from './modules/users/user.repository.js';
import { createWorkspaceRepository } from './modules/workspaces/workspace.repository.js';
import { createWorkspaceRouter } from './modules/workspaces/workspace.routes.js';
import { createWorkspaceService } from './modules/workspaces/workspace.service.js';

async function bootstrap(): Promise<void> {
  const env = getEnv();
  const logger = createLogger(env);
  const db = createDatabaseClient(env);
  const redis = createRedisClient(env);
  const checkAiService = createAiServiceChecker({
    enabled: env.AI_SERVICE_ENABLED,
    baseUrl: env.AI_SERVICE_URL,
    timeoutMs: env.AI_SERVICE_REQUEST_TIMEOUT_MS,
  });

  const emailQueueProducer = createEmailQueueProducer(
    {
      redisUrl: env.REDIS_URL,
      queueName: env.EMAIL_QUEUE_NAME,
      prefix: 'tracepilot',
      attempts: env.EMAIL_JOB_ATTEMPTS,
      retryDelayMs: env.EMAIL_RETRY_DELAY_MS,
    },
    logger,
  );

  const rateLimitStore = createRedisCounterStore(redis.client);
  const registerRateLimiter = createIpRateLimiter(rateLimitStore, 'register', {
    max: env.AUTH_REGISTER_RATE_LIMIT_MAX,
    windowSec: env.AUTH_REGISTER_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });
  const loginRateLimiter = createIpRateLimiter(rateLimitStore, 'login', {
    max: env.AUTH_LOGIN_IP_RATE_LIMIT_MAX,
    windowSec: env.AUTH_LOGIN_IP_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });
  const refreshRateLimiter = createIpRateLimiter(rateLimitStore, 'refresh', {
    max: env.AUTH_REFRESH_RATE_LIMIT_MAX,
    windowSec: env.AUTH_REFRESH_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });
  const sessionRateLimiter = createIpRateLimiter(rateLimitStore, 'sessions', {
    max: env.AUTH_SESSION_RATE_LIMIT_MAX,
    windowSec: env.AUTH_SESSION_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });
  const tokenRateLimiter = createIpRateLimiter(rateLimitStore, 'token', {
    max: env.AUTH_TOKEN_IP_MAX,
    windowSec: env.AUTH_TOKEN_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });
  const resendRateLimiter = createIpRateLimiter(rateLimitStore, 'resend', {
    max: env.AUTH_EMAIL_RESEND_IP_MAX,
    windowSec: env.AUTH_EMAIL_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });
  const forgotRateLimiter = createIpRateLimiter(rateLimitStore, 'forgot', {
    max: env.AUTH_FORGOT_IP_MAX,
    windowSec: env.AUTH_FORGOT_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });
  const accountFailureLimiter = createAccountFailureLimiter(rateLimitStore, {
    max: env.AUTH_LOGIN_ACCOUNT_RATE_LIMIT_MAX,
    windowSec: env.AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });
  const resendAccountLimiter = createAccountActionLimiter(rateLimitStore, 'resend', {
    max: env.AUTH_EMAIL_RESEND_ACCOUNT_MAX,
    windowSec: env.AUTH_EMAIL_RATE_LIMIT_WINDOW_SEC,
    cooldownSec: env.AUTH_EMAIL_RESEND_COOLDOWN_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });
  const forgotAccountLimiter = createAccountActionLimiter(rateLimitStore, 'forgot', {
    max: env.AUTH_FORGOT_ACCOUNT_MAX,
    windowSec: env.AUTH_FORGOT_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });

  const cookieConfig = {
    cookieName: env.REFRESH_COOKIE_NAME,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
  };

  const passwordOptions = {
    memoryCost: env.ARGON2_MEMORY_KIB,
    timeCost: env.ARGON2_TIME_COST,
    parallelism: env.ARGON2_PARALLELISM,
  };

  const jwtService = createJwtService({
    secret: env.JWT_ACCESS_SECRET,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    ttlSeconds: env.JWT_ACCESS_TTL_SECONDS,
  });

  const csrfProtection = createCsrfProtection({
    allowedOrigins: env.corsOriginsList,
    headerName: env.CSRF_HEADER_NAME,
  });

  const userRepository = createUserRepository();
  const workspaceRepository = createWorkspaceRepository();
  const emailDeliveryRepository = createEmailDeliveryRepository();
  const auditService = createAuditService(createAuditRepository());
  const sessionRepository = createSessionRepository({
    prisma: db.prisma,
    auditService,
  });
  const sessionService = createSessionService(sessionRepository);
  const authenticate = createAuthenticateMiddleware({
    jwtService,
    sessionRepository,
  });

  const authRepository = createAuthRepository({
    prisma: db.prisma,
    userRepository,
    workspaceRepository,
    sessionRepository,
    emailDeliveryRepository,
    auditService,
  });
  const authService = createAuthService({
    authRepository,
    sessionRepository,
    sessionService,
    jwtService,
    accountFailureLimiter,
    logger,
    passwordOptions,
    refreshTokenTtlSeconds: env.REFRESH_TOKEN_TTL_SECONDS,
    sessionAbsoluteTtlSeconds: env.SESSION_ABSOLUTE_TTL_SECONDS,
    verificationTtlMinutes: env.EMAIL_VERIFICATION_TTL_MINUTES,
    emailQueueProducer,
  });

  const emailVerificationService = createEmailVerificationService({
    verificationRepository: createEmailVerificationRepository({
      prisma: db.prisma,
      emailDeliveryRepository,
      auditService,
    }),
    userRepository,
    prisma: db.prisma,
    emailQueueProducer,
    resendAccountLimiter,
    verificationTtlMinutes: env.EMAIL_VERIFICATION_TTL_MINUTES,
    logger,
  });

  const passwordResetService = createPasswordResetService({
    passwordResetRepository: createPasswordResetRepository({
      prisma: db.prisma,
      emailDeliveryRepository,
      auditService,
    }),
    userRepository,
    prisma: db.prisma,
    emailQueueProducer,
    forgotAccountLimiter,
    passwordOptions,
    resetTtlMinutes: env.PASSWORD_RESET_TTL_MINUTES,
    logger,
  });

  const authRouter = createAuthRouter({
    authService,
    cookieConfig,
    registerRateLimiter,
    loginRateLimiter,
    refreshRateLimiter,
    sessionRateLimiter,
    csrfProtection,
    authenticate,
    emailVerificationService,
    passwordResetService,
    tokenRateLimiter,
    resendRateLimiter,
    forgotRateLimiter,
  });

  const workspaceRateLimiter = createIpRateLimiter(rateLimitStore, 'workspace', {
    max: env.WORKSPACE_RATE_LIMIT_MAX,
    windowSec: env.WORKSPACE_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });

  const authorizationService = createAuthorizationService(db.prisma);
  const requireWorkspaceAccess = createRequireWorkspaceAccess(authorizationService);

  const workspaceService = createWorkspaceService({
    prisma: db.prisma,
    workspaceRepository,
    authorizationService,
    auditService,
  });
  const memberService = createMemberService({
    prisma: db.prisma,
    memberRepository: createMemberRepository(),
    authorizationService,
    auditService,
  });
  const projectService = createProjectService({
    prisma: db.prisma,
    projectRepository: createProjectRepository(),
    authorizationService,
    auditService,
  });
  const environmentService = createEnvironmentService({
    prisma: db.prisma,
    environmentRepository: createEnvironmentRepository(),
    authorizationService,
    auditService,
  });
  const auditController = createAuditController(db.prisma, auditService);

  const manualCheckRateLimiter = createIpRateLimiter(rateLimitStore, 'manual-check', {
    max: env.MONITORING_MANUAL_CHECK_RATE_LIMIT_MAX,
    windowSec: env.MONITORING_MANUAL_CHECK_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });

  const monitoringPolicy = {
    approvedTargets: env.monitoringApprovedTargetsList,
    allowLoopbackTargets: env.MONITORING_ALLOW_LOOPBACK_TARGETS,
    isProduction: env.NODE_ENV === 'production',
  };

  const monitoringEventPublisher = createMonitoringEventPublisher(redis.client, logger);
  const logEventPublisher = createLogEventPublisher(redis.client, logger);

  const logRepository = createLogRepository(db.prisma);
  const logService = createLogService({
    prisma: db.prisma,
    logRepository,
    auditService,
    eventPublisher: logEventPublisher,
    retentionDays: env.LOG_RETENTION_DAYS,
    cleanupBatchSize: env.LOG_CLEANUP_BATCH_SIZE,
  });

  const metricEventPublisher = createMetricEventPublisher(redis.client, logger);
  const metricsRepository = createMetricsRepository(db.prisma);
  const metricsService = createMetricsService({
    prisma: db.prisma,
    metricsRepository,
    logRepository,
    eventPublisher: metricEventPublisher,
    retentionDays: env.LOG_RETENTION_DAYS,
    cleanupBatchSize: env.LOG_CLEANUP_BATCH_SIZE,
  });

  const notificationService = createNotificationService({
    prisma: db.prisma,
    auditService,
    emailQueueProducer,
    onRealtimeEvent: (evt) => {
      void redis.client
        .publish(
          'tracepilot:incidents:events',
          JSON.stringify({
            type: 'NOTIFICATION_CREATED',
            workspaceId: evt.workspaceId,
            userId: evt.userId,
            notificationId: evt.notificationId,
            notificationType: evt.type,
          }),
        )
        .catch(() => logger.warn('Notification realtime publish deferred'));
    },
  });
  const notificationRouter = createNotificationRouter({
    notificationService,
    authenticate,
  });

  const incidentService = createIncidentService({
    prisma: db.prisma,
    auditService,
    onIncidentEvent: (evt) => {
      const linkUrl = `/workspaces/${evt.workspaceId}/projects/${evt.projectId}/environments/${evt.environmentId}/incidents`;
      void notificationService
        .notify({
          workspaceId: evt.workspaceId,
          projectId: evt.projectId,
          environmentId: evt.environmentId,
          type: evt.type,
          severity: evt.severity,
          title: evt.title,
          message: evt.message,
          linkUrl,
          resourceType: 'INCIDENT',
          resourceId: evt.incidentId,
          dedupeKey: evt.dedupeKey,
          correlationId: evt.correlationId,
        })
        .catch(() => logger.warn({ incidentId: evt.incidentId }, 'Incident notification deferred'));
    },
  });

  const bullPrefix = process.env.BULLMQ_PREFIX || 'tracepilot';
  const investigationQueueName = env.AI_INVESTIGATION_QUEUE_NAME;
  // Two structured-output attempts plus transport overhead.
  const investigationTimeoutMs = Math.ceil(env.AI_REQUEST_TIMEOUT_SECONDS * 2000 + 10_000);
  const queueConnection = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    commandTimeout: 5000,
  });
  const workerConnection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  queueConnection.on('error', () => logger.warn('Investigation queue Redis unavailable'));
  workerConnection.on('error', () => logger.warn('Investigation worker Redis unavailable'));
  const investigationQueue = new Queue<{ investigationId: string }, unknown, string>(
    investigationQueueName,
    {
      connection: queueConnection,
      prefix: bullPrefix,
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { age: 3600, count: 200 },
        removeOnFail: { age: 86400, count: 200 },
      },
    },
  );
  investigationQueue.on('error', () => logger.warn('Investigation queue error'));
  const enqueueInvestigation = async (investigationId: string) => {
    if (queueConnection.status !== 'ready') throw new Error('Investigation Redis unavailable');
    await investigationQueue.add(
      'analyze-incident',
      { investigationId },
      { jobId: `inv-${investigationId}` },
    );
  };

  const investigationService = createInvestigationService({
    prisma: db.prisma,
    auditService,
    analyzeClient: createDefaultAnalyzeClient({
      baseUrl: env.AI_SERVICE_URL,
      internalApiKey: env.AI_INTERNAL_API_KEY,
      timeoutMs: investigationTimeoutMs,
    }),
    enqueueJob: enqueueInvestigation,
    retrieveKnowledge: async (scope, incidentId) => {
      const query = await knowledgeService.incidentQuery(scope.workspaceId, incidentId);
      if (query.projectId !== scope.projectId) throw new Error('Knowledge scope mismatch');
      const result = await knowledgeService.search(
        scope.workspaceId,
        { ...query, mode: 'hybrid', limit: 5 },
        45_000,
      );
      const matches = result.items.filter(
        (match) =>
          match.semanticSimilarity !== null &&
          match.semanticSimilarity >= env.KNOWLEDGE_MIN_SIMILARITY,
      );
      const sources = matches.slice(0, 3).map((match, index) => ({
        id: 'K' + String(index + 1).padStart(3, '0'),
        documentId: match.documentId,
        versionId: match.versionId,
        chunkId: match.chunkId,
        title: sanitizeKnowledgeText(match.title, 180).slice(0, 180),
        heading: match.heading ? sanitizeKnowledgeText(match.heading, 120).slice(0, 120) : null,
        text: sanitizeKnowledgeText(match.text, 700).slice(0, 700),
      }));
      return { status: sources.length ? 'RETRIEVED' : 'NO_MATCH', sources };
    },
    onStatusChange: (row) => {
      void redis.client
        .publish(
          'tracepilot:incidents:events',
          JSON.stringify({
            type: 'INVESTIGATION_UPDATED',
            workspaceId: row.workspaceId,
            projectId: row.projectId,
            environmentId: row.environmentId,
            incidentId: row.incidentId,
            status: row.status,
          }),
        )
        .catch(() => logger.warn('Investigation status notification deferred'));
      if (row.status === 'COMPLETED' || row.status === 'FAILED') {
        const isDone = row.status === 'COMPLETED';
        void notificationService
          .notify({
            workspaceId: row.workspaceId,
            projectId: row.projectId,
            environmentId: row.environmentId,
            type: isDone ? 'INVESTIGATION_COMPLETED' : 'INVESTIGATION_FAILED',
            severity: isDone ? 'INFO' : 'MEDIUM',
            title: isDone ? 'AI investigation completed' : 'AI investigation failed',
            message: isDone
              ? 'An evidence-grounded investigation report is ready for review.'
              : 'An AI investigation could not complete. Core monitoring remains operational.',
            linkUrl: `/workspaces/${row.workspaceId}/projects/${row.projectId}/environments/${row.environmentId}/incidents/${row.incidentId}/investigations/${row.id}`,
            resourceType: 'INCIDENT_INVESTIGATION',
            resourceId: row.id,
            dedupeKey: `investigation:${row.id}:${row.status.toLowerCase()}`,
            targetUserIds: row.requestedByUserId ? [row.requestedByUserId] : undefined,
          })
          .catch(() => logger.warn({ investigationId: row.id }, 'AI notification deferred'));
      }
    },
    onEnqueueFailure: (id) =>
      logger.warn({ investigationId: id }, 'Investigation queue submission deferred'),
  });

  const investigationWorker = new Worker<{ investigationId: string }>(
    investigationQueueName,
    async (job) => {
      const payload = investigationJobSchema.parse(job.data);
      const result = await investigationService.executeInvestigation(
        payload.investigationId,
        job.id,
        job.attemptsMade + 1 < (job.opts.attempts ?? 1),
      );
      if (result?.status === 'FAILED')
        throw new UnrecoverableError(result.errorCode ?? 'INVESTIGATION_FAILED');
    },
    {
      connection: workerConnection,
      prefix: bullPrefix,
      concurrency: env.AI_MAX_CONCURRENT_REQUESTS,
    },
  );
  investigationWorker.on('error', () => logger.warn('Investigation worker error'));
  investigationWorker.on('failed', (job, err) => {
    logger.warn({ jobId: job?.id, err: err.message }, 'AI investigation job failed');
  });

  let recoveryInFlight: Promise<void> | undefined;
  const recoverInvestigations = () => {
    if (recoveryInFlight) return;
    recoveryInFlight = investigationService
      .recoverInvestigations({
        runningTimeoutMs: investigationTimeoutMs + 60_000,
        queuedTimeoutMs: 2 * 60 * 60_000,
        ensureQueued: async (id) => {
          if (queueConnection.status !== 'ready')
            throw new Error('Investigation Redis unavailable');
          const job = await investigationQueue.getJob(`inv-${id}`);
          if (!job) await enqueueInvestigation(id);
          else if ((await job.isFailed()) || (await job.isCompleted())) {
            // A terminal queue entry with a queued database record is recoverable.
            await job.remove();
            await enqueueInvestigation(id);
          }
        },
      })
      .catch(() => logger.warn('Investigation recovery sweep failed'))
      .finally(() => {
        recoveryInFlight = undefined;
      });
  };
  const recoveryTimer = setInterval(recoverInvestigations, 15_000);
  recoveryTimer.unref();
  recoverInvestigations();

  const ingestIpRateLimiter = createIpRateLimiter(rateLimitStore, 'ingest-ip', {
    max: env.LOG_INGEST_IP_RATE_LIMIT_MAX,
    windowSec: env.LOG_INGEST_RATE_LIMIT_WINDOW_SEC,
    prefix: env.AUTH_RATE_LIMIT_PREFIX,
    pepper: env.AUTH_RATE_LIMIT_KEY_PEPPER,
  });

  const ingestRouter = createIngestRouter({
    logService,
    metricsService,
    maxBatchSize: env.LOG_INGEST_MAX_BATCH_SIZE,
    bodyLimit: env.LOG_INGEST_BODY_LIMIT,
    ipRateLimiter: ingestIpRateLimiter,
    credentialRateLimiter: async (keyId: string) => {
      const key = `${env.AUTH_RATE_LIMIT_PREFIX}:ingest-cred:${keyId}`;
      const result = await rateLimitStore.increment(key, env.LOG_INGEST_RATE_LIMIT_WINDOW_SEC);
      return {
        allowed: result.count <= env.LOG_INGEST_CRED_RATE_LIMIT_MAX,
        retryAfterSec: Math.max(1, Math.ceil(result.ttlMs / 1000)),
      };
    },
  });

  const serviceRepository = createServiceRepository();
  const healthCheckRepository = createHealthCheckRepository();
  const serviceService = createServiceService({
    prisma: db.prisma,
    serviceRepository,
    authorizationService,
    auditService,
    policy: monitoringPolicy,
    eventPublisher: monitoringEventPublisher,
  });
  const healthCheckService = createHealthCheckService({
    prisma: db.prisma,
    redis: redis.client,
    serviceRepository,
    healthCheckRepository,
    auditService,
    policy: monitoringPolicy,
    cooldownSec: env.MONITORING_CHECK_COOLDOWN_SEC,
    maxResponseBytes: env.MONITORING_MAX_RESPONSE_BYTES,
    eventPublisher: monitoringEventPublisher,
  });

  const knowledgeQueue = new Queue<{ versionId: string }>('tracepilot-knowledge', {
    connection: queueConnection,
    prefix: bullPrefix,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { age: 3600, count: 200 },
      removeOnFail: { age: 86400, count: 200 },
    },
  });
  knowledgeQueue.on('error', () => logger.warn('Knowledge queue unavailable'));
  const knowledgeService = createKnowledgeService({
    prisma: db.prisma,
    auditService,
    url: env.AI_SERVICE_URL,
    token: env.AI_INTERNAL_API_KEY,
    timeoutMs: env.KNOWLEDGE_TIMEOUT_MS,
    candidateLimit: env.KNOWLEDGE_CANDIDATES,
    rrfConstant: env.KNOWLEDGE_RRF_CONSTANT,
    minSimilarity: env.KNOWLEDGE_MIN_SIMILARITY,
    enqueue: async (id) => {
      if (queueConnection.status !== 'ready') throw Error('Redis unavailable');
      const existing = await knowledgeQueue.getJob('knowledge-' + id);
      if (existing && ((await existing.isCompleted()) || (await existing.isFailed())))
        await existing.remove();
      await knowledgeQueue.add('index', { versionId: id }, { jobId: 'knowledge-' + id });
    },
  });
  const knowledgeWorker = new Worker<{ versionId: string }>(
    'tracepilot-knowledge',
    async (job) => {
      const id = job.data.versionId;
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new UnrecoverableError('Invalid knowledge job');
      try {
        await knowledgeService.process(id, job.attemptsMade + 1 < (job.opts.attempts ?? 1));
      } catch (error) {
        if (error instanceof ValidationError) throw new UnrecoverableError('Invalid index input');
        throw error;
      }
    },
    { connection: workerConnection, prefix: bullPrefix, concurrency: env.KNOWLEDGE_CONCURRENCY },
  );
  knowledgeWorker.on('error', () => logger.warn('Knowledge worker unavailable'));
  knowledgeWorker.on('failed', () => logger.warn('Knowledge indexing attempt failed'));
  let knowledgeRecovery: Promise<void> | undefined;
  const knowledgeTimer = setInterval(() => {
    if (!knowledgeRecovery)
      knowledgeRecovery = knowledgeService
        .recover()
        .catch(() => logger.warn('Knowledge recovery failed'))
        .finally(() => {
          knowledgeRecovery = undefined;
        });
  }, 15000);
  knowledgeTimer.unref();

  const assistantService = createAssistantService({
    prisma: db.prisma,
    auditService,
    chatClient: createDefaultAssistantClient({
      baseUrl: env.AI_SERVICE_URL,
      internalApiKey: env.AI_INTERNAL_API_KEY,
      timeoutMs: Math.ceil(env.AI_REQUEST_TIMEOUT_SECONDS * 1000 + 10_000),
    }),
  });

  const workspaceRouter = createWorkspaceRouter({
    workspaceService,
    memberService,
    projectService,
    environmentService,
    serviceService,
    healthCheckService,
    logService,
    metricsService,
    incidentService,
    investigationService,
    assistantService,
    knowledgeService,
    auditController,
    authenticate,
    requireWorkspaceAccess,
    rateLimiter: workspaceRateLimiter,
    manualCheckRateLimiter,
  });

  const mcpService = createMcpService({
    prisma: db.prisma,
    auditService,
    serviceRepository,
    healthCheckRepository,
    logRepository,
    metricsRepository,
    incidentService,
    investigationService,
    knowledgeService,
    knowledgeMinSimilarity: env.KNOWLEDGE_MIN_SIMILARITY,
  });
  const mcpRouter = createMcpRouter({
    mcpService,
    internalApiKey: env.AI_INTERNAL_API_KEY,
  });

  const app = createApp({
    env,
    logger,
    healthProviders: {
      checkDatabase: db.checkConnectivity,
      checkRedis: redis.checkConnectivity,
      checkAiService,
    },
    authRouter,
    workspaceRouter,
    ingestRouter,
    mcpRouter,
    notificationRouter,
    csrfHeaderName: env.CSRF_HEADER_NAME,
  });

  const server = http.createServer(app);
  const realtimeServer = await attachMonitoringRealtimeServer({
    httpServer: server,
    allowedOrigins: env.corsOriginsList,
    redis: redis.client,
    prisma: db.prisma,
    jwtService,
    sessionRepository,
    authorizationService,
    logger,
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.API_PORT, env.API_HOST, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  logger.info(
    {
      host: env.API_HOST,
      port: env.API_PORT,
      environment: env.NODE_ENV,
      aiServiceEnabled: env.AI_SERVICE_ENABLED,
    },
    'TracePilot API listening',
  );

  let isShuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info({ signal }, 'Graceful shutdown initiated');
    clearInterval(recoveryTimer);
    clearInterval(knowledgeTimer);

    const forceTimer = setTimeout(() => {
      logger.error('Shutdown timeout exceeded; forcing exit');
      process.exit(1);
    }, investigationTimeoutMs + 15_000);
    forceTimer.unref();

    try {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      await recoveryInFlight;
      await knowledgeRecovery;
      await knowledgeWorker.close();
      await knowledgeQueue.close();
      await investigationWorker.close();
      await investigationQueue.close();
      await Promise.allSettled([queueConnection.quit(), workerConnection.quit()]);
      await Promise.allSettled([
        realtimeServer.close(),
        emailQueueProducer.close(),
        db.close(),
        redis.close(),
      ]);
      logger.info('TracePilot API shut down cleanly');
      process.exit(0);
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Error during shutdown',
      );
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

bootstrap().catch((err) => {
  process.stderr.write(
    `Fatal API startup error: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
});
