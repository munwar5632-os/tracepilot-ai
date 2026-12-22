import crypto from 'node:crypto';
import { validateMonitoringTarget, type MonitoringPolicyConfig } from '@tracepilot/monitoring';
import type { AuthorizationService } from '../../authorization/authorization.service.js';
import { PERMISSIONS } from '../../authorization/permissions.js';
import {
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} from '../../lib/errors.js';
import type { PrismaClient } from '../../lib/prisma.js';
import { isDatabaseUnavailableError, isServiceSlugConflict } from '../../lib/prisma-errors.js';
import { buildCursorPage, decodeCursor } from '../../utils/pagination.js';
import { toKebabSlug } from '../../utils/slug.js';
import { AUDIT_ACTIONS, type AuditService } from '../audit/audit.service.js';
import type { MonitoringEventPublisher } from '../../realtime/realtime.publisher.js';
import { mapMonitoredService } from './service.mapper.js';
import type { ServiceRepository } from './service.repository.js';
import type {
  CreateServiceBody,
  ListServicesQuery,
  UpdateServiceBody,
} from './service.validation.js';

const MAX_AUTO_SLUG_ATTEMPTS = 5;

function buildServiceSlug(name: string, attempt: number): string {
  const base = toKebabSlug(name, 'service', 68);
  if (attempt === 0) return base;
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base}-${suffix}`;
}

function rethrowIfDbUnavailable(err: unknown): never {
  if (isDatabaseUnavailableError(err)) {
    throw new ServiceUnavailableError('Database service is temporarily unavailable.');
  }
  throw err;
}

export interface ServiceServiceDeps {
  prisma: PrismaClient;
  serviceRepository: ServiceRepository;
  authorizationService: AuthorizationService;
  auditService: AuditService;
  policy: MonitoringPolicyConfig;
  eventPublisher?: MonitoringEventPublisher;
}

export function createServiceService(deps: ServiceServiceDeps) {
  const { prisma, serviceRepository, authorizationService, auditService, policy, eventPublisher } =
    deps;

  return {
    getApprovedTargets(requestId: string) {
      return {
        success: true as const,
        data: {
          approvedTargets: policy.approvedTargets,
          allowLoopbackTargets: !policy.isProduction && policy.allowLoopbackTargets,
        },
        requestId,
      };
    },

    async listServices(params: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      query: ListServicesQuery;
      requestId: string;
    }) {
      try {
        const parent = await serviceRepository.findActiveParentEnvironment(
          prisma,
          params.workspaceId,
          params.projectId,
          params.environmentId,
        );
        if (!parent) {
          throw new NotFoundError('Environment not found.');
        }

        const cursor = params.query.cursor ? decodeCursor(params.query.cursor) : undefined;
        const rows = await serviceRepository.listByEnvironment(prisma, {
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          limit: params.query.limit,
          cursor,
          search: params.query.search,
          status: params.query.status,
          serviceType: params.query.serviceType,
        });
        const page = buildCursorPage(rows, params.query.limit, (r) => r.createdAt);
        return {
          success: true as const,
          data: page.items.map(mapMonitoredService),
          pagination: page.pagination,
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async getService(params: {
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      requestId: string;
    }) {
      try {
        const service = await serviceRepository.findActiveById(prisma, params);
        if (!service) {
          throw new NotFoundError('Service not found.');
        }
        return {
          success: true as const,
          data: { service: mapMonitoredService(service) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async createService(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      input: CreateServiceBody;
      requestId: string;
    }) {
      const validation = validateMonitoringTarget(params.input.targetUrl, policy);
      if (!validation.allowed) {
        throw new ValidationError(validation.safeErrorMessage);
      }

      const maxAttempts = params.input.slug ? 1 : MAX_AUTO_SLUG_ATTEMPTS;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const slug = params.input.slug ?? buildServiceSlug(params.input.name, attempt);
        try {
          const service = await prisma.$transaction(async (tx) => {
            await authorizationService.assertWorkspacePermissionInTx(
              tx,
              params.actorUserId,
              params.workspaceId,
              PERMISSIONS.SERVICE_CREATE,
            );

            const parent = await serviceRepository.findActiveParentEnvironment(
              tx,
              params.workspaceId,
              params.projectId,
              params.environmentId,
            );
            if (!parent) {
              throw new NotFoundError('Environment not found.');
            }

            const now = new Date();
            const created = await serviceRepository.create(tx, {
              workspaceId: params.workspaceId,
              projectId: params.projectId,
              environmentId: params.environmentId,
              name: params.input.name,
              slug,
              description: params.input.description ?? null,
              serviceType: params.input.serviceType,
              targetUrl: validation.canonicalUrl,
              httpMethod: params.input.httpMethod,
              expectedStatusCode: params.input.expectedStatusCode,
              checkIntervalSeconds: params.input.checkIntervalSeconds,
              timeoutMs: params.input.timeoutMs,
              failureThreshold: params.input.failureThreshold,
              recoveryThreshold: params.input.recoveryThreshold,
              nextCheckAt: now,
              createdById: params.actorUserId,
            });

            await serviceRepository.openMonitoringWindow(tx, {
              workspaceId: params.workspaceId,
              projectId: params.projectId,
              environmentId: params.environmentId,
              serviceId: created.id,
              configurationVersion: created.configurationVersion,
              checkIntervalSeconds: created.checkIntervalSeconds,
              isEnabled: created.isEnabled,
              startedAt: created.createdAt,
            });

            await auditService.record(tx, {
              workspaceId: params.workspaceId,
              actorUserId: params.actorUserId,
              action: AUDIT_ACTIONS.SERVICE_CREATED,
              resourceType: 'monitored_service',
              resourceId: created.id,
              correlationId: params.requestId,
              metadata: {
                projectId: params.projectId,
                environmentId: params.environmentId,
                slug: created.slug,
                serviceType: created.serviceType,
              },
            });

            return created;
          });

          await eventPublisher?.publish({
            type: 'service.created',
            workspaceId: params.workspaceId,
            projectId: params.projectId,
            environmentId: params.environmentId,
            serviceId: service.id,
            payload: {
              serviceName: service.name,
              currentStatus: service.currentStatus,
              configurationVersion: service.configurationVersion,
              isEnabled: service.isEnabled,
            },
          });

          return {
            success: true as const,
            data: { service: mapMonitoredService(service) },
            requestId: params.requestId,
          };
        } catch (err) {
          if (isServiceSlugConflict(err)) {
            if (params.input.slug || attempt === maxAttempts - 1) {
              throw new ConflictError(
                'A service with that slug already exists in this environment.',
                'SERVICE_SLUG_CONFLICT',
              );
            }
            continue;
          }
          rethrowIfDbUnavailable(err);
        }
      }

      throw new ConflictError(
        'A service with that slug already exists in this environment.',
        'SERVICE_SLUG_CONFLICT',
      );
    },

    async updateService(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      input: UpdateServiceBody;
      requestId: string;
    }) {
      let canonicalTargetUrl: string | undefined;
      if (params.input.targetUrl !== undefined) {
        const validation = validateMonitoringTarget(params.input.targetUrl, policy);
        if (!validation.allowed) {
          throw new ValidationError(validation.safeErrorMessage);
        }
        canonicalTargetUrl = validation.canonicalUrl;
      }

      try {
        const updated = await prisma.$transaction(async (tx) => {
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.actorUserId,
            params.workspaceId,
            PERMISSIONS.SERVICE_UPDATE,
          );

          const existing = await serviceRepository.findActiveById(tx, {
            workspaceId: params.workspaceId,
            projectId: params.projectId,
            environmentId: params.environmentId,
            serviceId: params.serviceId,
          });
          if (!existing) {
            throw new NotFoundError('Service not found.');
          }

          const nextInterval = params.input.checkIntervalSeconds ?? existing.checkIntervalSeconds;
          const nextTimeout = params.input.timeoutMs ?? existing.timeoutMs;
          if (nextTimeout >= nextInterval * 1000) {
            throw new ValidationError('Timeout must be shorter than the check interval.');
          }

          const intervalChanged =
            params.input.checkIntervalSeconds !== undefined &&
            params.input.checkIntervalSeconds !== existing.checkIntervalSeconds;
          const probeConfigChanged =
            (canonicalTargetUrl !== undefined && canonicalTargetUrl !== existing.targetUrl) ||
            (params.input.httpMethod !== undefined &&
              params.input.httpMethod !== existing.httpMethod) ||
            (params.input.expectedStatusCode !== undefined &&
              params.input.expectedStatusCode !== existing.expectedStatusCode);
          const scheduleVersionChanged = probeConfigChanged || intervalChanged;
          const now = new Date();

          const saved = await serviceRepository.update(tx, {
            workspaceId: params.workspaceId,
            projectId: params.projectId,
            environmentId: params.environmentId,
            serviceId: params.serviceId,
            data: {
              ...(params.input.name !== undefined ? { name: params.input.name } : {}),
              ...(params.input.description !== undefined
                ? { description: params.input.description }
                : {}),
              ...(params.input.serviceType !== undefined
                ? { serviceType: params.input.serviceType }
                : {}),
              ...(canonicalTargetUrl !== undefined ? { targetUrl: canonicalTargetUrl } : {}),
              ...(params.input.httpMethod !== undefined
                ? { httpMethod: params.input.httpMethod }
                : {}),
              ...(params.input.expectedStatusCode !== undefined
                ? { expectedStatusCode: params.input.expectedStatusCode }
                : {}),
              ...(params.input.checkIntervalSeconds !== undefined
                ? { checkIntervalSeconds: params.input.checkIntervalSeconds }
                : {}),
              ...(params.input.timeoutMs !== undefined
                ? { timeoutMs: params.input.timeoutMs }
                : {}),
              ...(params.input.failureThreshold !== undefined
                ? { failureThreshold: params.input.failureThreshold }
                : {}),
              ...(params.input.recoveryThreshold !== undefined
                ? { recoveryThreshold: params.input.recoveryThreshold }
                : {}),
              ...(scheduleVersionChanged
                ? {
                    configurationVersion: { increment: 1 },
                    schedulingLeaseUntil: null,
                    ...(existing.isEnabled ? { nextCheckAt: now } : {}),
                  }
                : {}),
              ...(probeConfigChanged
                ? {
                    currentStatus: existing.isEnabled ? 'UNKNOWN' : 'PAUSED',
                    consecutiveFailures: 0,
                    consecutiveSuccesses: 0,
                    lastLatencyMs: null,
                  }
                : {}),
            },
          });

          if (!saved) {
            throw new NotFoundError('Service not found.');
          }

          if (scheduleVersionChanged) {
            await serviceRepository.closeActiveMonitoringWindows(tx, {
              workspaceId: params.workspaceId,
              serviceId: saved.id,
              endedAt: now,
            });
            await serviceRepository.openMonitoringWindow(tx, {
              workspaceId: params.workspaceId,
              projectId: params.projectId,
              environmentId: params.environmentId,
              serviceId: saved.id,
              configurationVersion: saved.configurationVersion,
              checkIntervalSeconds: saved.checkIntervalSeconds,
              isEnabled: saved.isEnabled,
              startedAt: now,
            });
          }

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.SERVICE_UPDATED,
            resourceType: 'monitored_service',
            resourceId: saved.id,
            correlationId: params.requestId,
            metadata: {
              projectId: params.projectId,
              environmentId: params.environmentId,
              probeConfigChanged,
              configurationVersion: saved.configurationVersion,
            },
          });

          return saved;
        });

        await eventPublisher?.publish({
          type: 'service.updated',
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: updated.id,
          payload: {
            serviceName: updated.name,
            currentStatus: updated.currentStatus,
            configurationVersion: updated.configurationVersion,
            isEnabled: updated.isEnabled,
          },
        });

        return {
          success: true as const,
          data: { service: mapMonitoredService(updated) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async pauseService(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      requestId: string;
    }) {
      try {
        const updated = await prisma.$transaction(async (tx) => {
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.actorUserId,
            params.workspaceId,
            PERMISSIONS.SERVICE_PAUSE,
          );

          const existing = await serviceRepository.findActiveById(tx, params);
          if (!existing) {
            throw new NotFoundError('Service not found.');
          }

          const now = new Date();
          const saved = await serviceRepository.update(tx, {
            ...params,
            data: {
              isEnabled: false,
              currentStatus: 'PAUSED',
              nextCheckAt: null,
              schedulingLeaseUntil: null,
              configurationVersion: { increment: 1 },
            },
          });
          if (!saved) throw new NotFoundError('Service not found.');

          await serviceRepository.closeActiveMonitoringWindows(tx, {
            workspaceId: params.workspaceId,
            serviceId: saved.id,
            endedAt: now,
          });
          await serviceRepository.openMonitoringWindow(tx, {
            workspaceId: params.workspaceId,
            projectId: params.projectId,
            environmentId: params.environmentId,
            serviceId: saved.id,
            configurationVersion: saved.configurationVersion,
            checkIntervalSeconds: saved.checkIntervalSeconds,
            isEnabled: false,
            startedAt: now,
          });

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.SERVICE_PAUSED,
            resourceType: 'monitored_service',
            resourceId: saved.id,
            correlationId: params.requestId,
            metadata: { projectId: params.projectId, environmentId: params.environmentId },
          });

          return saved;
        });

        await eventPublisher?.publish({
          type: 'service.paused',
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: updated.id,
          payload: {
            serviceName: updated.name,
            currentStatus: updated.currentStatus,
            configurationVersion: updated.configurationVersion,
            isEnabled: false,
          },
        });

        return {
          success: true as const,
          data: { service: mapMonitoredService(updated) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async resumeService(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      requestId: string;
    }) {
      try {
        const updated = await prisma.$transaction(async (tx) => {
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.actorUserId,
            params.workspaceId,
            PERMISSIONS.SERVICE_RESUME,
          );

          const existing = await serviceRepository.findActiveById(tx, params);
          if (!existing) {
            throw new NotFoundError('Service not found.');
          }

          const now = new Date();
          const saved = await serviceRepository.update(tx, {
            ...params,
            data: {
              isEnabled: true,
              currentStatus: 'UNKNOWN',
              consecutiveFailures: 0,
              consecutiveSuccesses: 0,
              nextCheckAt: now,
              schedulingLeaseUntil: null,
              configurationVersion: { increment: 1 },
            },
          });
          if (!saved) throw new NotFoundError('Service not found.');

          await serviceRepository.closeActiveMonitoringWindows(tx, {
            workspaceId: params.workspaceId,
            serviceId: saved.id,
            endedAt: now,
          });
          await serviceRepository.openMonitoringWindow(tx, {
            workspaceId: params.workspaceId,
            projectId: params.projectId,
            environmentId: params.environmentId,
            serviceId: saved.id,
            configurationVersion: saved.configurationVersion,
            checkIntervalSeconds: saved.checkIntervalSeconds,
            isEnabled: true,
            startedAt: now,
          });

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.SERVICE_RESUMED,
            resourceType: 'monitored_service',
            resourceId: saved.id,
            correlationId: params.requestId,
            metadata: { projectId: params.projectId, environmentId: params.environmentId },
          });

          return saved;
        });

        await eventPublisher?.publish({
          type: 'service.resumed',
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: updated.id,
          payload: {
            serviceName: updated.name,
            currentStatus: updated.currentStatus,
            configurationVersion: updated.configurationVersion,
            isEnabled: true,
          },
        });

        return {
          success: true as const,
          data: { service: mapMonitoredService(updated) },
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },

    async archiveService(params: {
      actorUserId: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      serviceId: string;
      requestId: string;
    }) {
      try {
        await prisma.$transaction(async (tx) => {
          await authorizationService.assertWorkspacePermissionInTx(
            tx,
            params.actorUserId,
            params.workspaceId,
            PERMISSIONS.SERVICE_ARCHIVE,
          );

          const existing = await serviceRepository.findActiveById(tx, params);
          if (!existing) {
            throw new NotFoundError('Service not found.');
          }

          const now = new Date();
          const saved = await serviceRepository.update(tx, {
            ...params,
            data: {
              archivedAt: now,
              isEnabled: false,
              nextCheckAt: null,
              schedulingLeaseUntil: null,
              configurationVersion: { increment: 1 },
            },
          });
          if (!saved) throw new NotFoundError('Service not found.');

          await serviceRepository.closeActiveMonitoringWindows(tx, {
            workspaceId: params.workspaceId,
            serviceId: saved.id,
            endedAt: now,
          });

          await auditService.record(tx, {
            workspaceId: params.workspaceId,
            actorUserId: params.actorUserId,
            action: AUDIT_ACTIONS.SERVICE_ARCHIVED,
            resourceType: 'monitored_service',
            resourceId: saved.id,
            correlationId: params.requestId,
            metadata: { projectId: params.projectId, environmentId: params.environmentId },
          });
        });

        await eventPublisher?.publish({
          type: 'service.archived',
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          serviceId: params.serviceId,
          payload: { isEnabled: false },
        });

        return {
          success: true as const,
          message: 'Service archived.',
          requestId: params.requestId,
        };
      } catch (err) {
        rethrowIfDbUnavailable(err);
      }
    },
  };
}

export type ServiceService = ReturnType<typeof createServiceService>;
