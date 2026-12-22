import type {
  HttpMethod,
  Prisma,
  ServiceStatus,
  ServiceType,
} from '../../generated/prisma/client.js';
import type { DbClient } from '../users/user.repository.js';

export interface CreateServiceData {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  name: string;
  slug: string;
  description: string | null;
  serviceType: ServiceType;
  targetUrl: string;
  httpMethod: HttpMethod;
  expectedStatusCode: number;
  checkIntervalSeconds: number;
  timeoutMs: number;
  failureThreshold: number;
  recoveryThreshold: number;
  nextCheckAt?: Date | null;
  createdById: string;
}

export interface ListServicesOptions {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  limit: number;
  cursor?: { timestamp: Date; id: string };
  search?: string;
  status?: ServiceStatus;
  serviceType?: ServiceType;
}

export function createServiceRepository() {
  return {
    async findActiveParentEnvironment(
      db: DbClient,
      workspaceId: string,
      projectId: string,
      environmentId: string,
    ) {
      return db.environment.findFirst({
        where: {
          id: environmentId,
          projectId,
          workspaceId,
          workspace: { archivedAt: null },
          project: { archivedAt: null },
        },
        select: { id: true, projectId: true, workspaceId: true },
      });
    },

    async findActiveById(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
      },
    ) {
      return db.monitoredService.findFirst({
        where: {
          id: params.serviceId,
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          archivedAt: null,
          workspace: { archivedAt: null },
          project: { archivedAt: null },
        },
      });
    },

    async listByEnvironment(db: DbClient, options: ListServicesOptions) {
      const where: Prisma.MonitoredServiceWhereInput = {
        workspaceId: options.workspaceId,
        projectId: options.projectId,
        environmentId: options.environmentId,
        archivedAt: null,
        ...(options.status ? { currentStatus: options.status } : {}),
        ...(options.serviceType ? { serviceType: options.serviceType } : {}),
      };

      if (options.search) {
        where.OR = [
          { name: { contains: options.search, mode: 'insensitive' } },
          { slug: { contains: options.search, mode: 'insensitive' } },
        ];
      }

      if (options.cursor) {
        where.AND = [
          {
            OR: [
              { createdAt: { lt: options.cursor.timestamp } },
              {
                AND: [{ createdAt: options.cursor.timestamp }, { id: { lt: options.cursor.id } }],
              },
            ],
          },
        ];
      }

      return db.monitoredService.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: options.limit + 1,
      });
    },

    async create(db: DbClient, data: CreateServiceData) {
      return db.monitoredService.create({ data });
    },

    async update(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
        data: Prisma.MonitoredServiceUpdateInput;
      },
    ) {
      const updated = await db.monitoredService.updateMany({
        where: {
          id: params.serviceId,
          workspaceId: params.workspaceId,
          projectId: params.projectId,
          environmentId: params.environmentId,
          archivedAt: null,
        },
        data: params.data,
      });
      if (updated.count === 0) return null;
      return db.monitoredService.findUnique({ where: { id: params.serviceId } });
    },

    async applyHealthTransitionIfVersionMatches(
      db: DbClient,
      params: {
        serviceId: string;
        workspaceId: string;
        expectedConfigurationVersion: number;
        currentStatus: ServiceStatus;
        consecutiveFailures: number;
        consecutiveSuccesses: number;
        lastCheckedAt: Date;
        lastLatencyMs: number;
        lastSuccessfulAt?: Date;
        lastFailedAt?: Date;
      },
    ) {
      const result = await db.monitoredService.updateMany({
        where: {
          id: params.serviceId,
          workspaceId: params.workspaceId,
          configurationVersion: params.expectedConfigurationVersion,
          archivedAt: null,
          isEnabled: true,
        },
        data: {
          currentStatus: params.currentStatus,
          consecutiveFailures: params.consecutiveFailures,
          consecutiveSuccesses: params.consecutiveSuccesses,
          lastCheckedAt: params.lastCheckedAt,
          lastLatencyMs: params.lastLatencyMs,
          ...(params.lastSuccessfulAt ? { lastSuccessfulAt: params.lastSuccessfulAt } : {}),
          ...(params.lastFailedAt ? { lastFailedAt: params.lastFailedAt } : {}),
        },
      });
      return result.count > 0;
    },

    async openMonitoringWindow(
      db: DbClient,
      params: {
        workspaceId: string;
        projectId: string;
        environmentId: string;
        serviceId: string;
        configurationVersion: number;
        checkIntervalSeconds: number;
        isEnabled: boolean;
        startedAt: Date;
      },
    ) {
      return db.serviceMonitoringWindow.create({ data: params });
    },

    async closeActiveMonitoringWindows(
      db: DbClient,
      params: {
        workspaceId: string;
        serviceId: string;
        endedAt: Date;
      },
    ) {
      return db.serviceMonitoringWindow.updateMany({
        where: {
          workspaceId: params.workspaceId,
          serviceId: params.serviceId,
          endedAt: null,
        },
        data: { endedAt: params.endedAt },
      });
    },

    async listMonitoringWindowsOverlapping(
      db: DbClient,
      params: {
        workspaceId: string;
        serviceId: string;
        rangeStart: Date;
        rangeEnd: Date;
      },
    ) {
      return db.serviceMonitoringWindow.findMany({
        where: {
          workspaceId: params.workspaceId,
          serviceId: params.serviceId,
          startedAt: { lte: params.rangeEnd },
          OR: [{ endedAt: null }, { endedAt: { gte: params.rangeStart } }],
        },
        orderBy: [{ startedAt: 'asc' }],
      });
    },
  };
}

export type ServiceRepository = ReturnType<typeof createServiceRepository>;
