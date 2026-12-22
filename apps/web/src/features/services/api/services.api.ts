import { apiRequest } from '@/lib/api/client';
import { buildQueryString } from '@/lib/api/query-string';
import type { CursorPage } from '@/types/domain';
import type {
  CreateServiceInput,
  HealthCheckDto,
  MonitoredServiceDto,
  ServiceType,
  UpdateServiceInput,
} from '@/features/services/types/service.types';
import type { ServiceStatus } from '@/lib/realtime/socket.types';

export interface ServiceScope {
  workspaceId: string;
  projectId: string;
  environmentId: string;
}

function servicesBase(scope: ServiceScope): string {
  return `/api/v1/workspaces/${encodeURIComponent(scope.workspaceId)}/projects/${encodeURIComponent(scope.projectId)}/environments/${encodeURIComponent(scope.environmentId)}/services`;
}

export interface ListServicesParams {
  limit?: number;
  cursor?: string | null;
  search?: string;
  status?: ServiceStatus;
  serviceType?: ServiceType;
  signal?: AbortSignal;
}

export const servicesApi = {
  list(scope: ServiceScope, params: ListServicesParams = {}) {
    const qs = buildQueryString({
      limit: params.limit ?? 20,
      cursor: params.cursor ?? undefined,
      search: params.search || undefined,
      status: params.status,
      serviceType: params.serviceType,
    });
    return apiRequest<CursorPage<MonitoredServiceDto>>(`${servicesBase(scope)}${qs}`, {
      method: 'GET',
      auth: true,
      signal: params.signal,
    });
  },

  getById(scope: ServiceScope, serviceId: string, signal?: AbortSignal) {
    return apiRequest<{ success: true; data: { service: MonitoredServiceDto } }>(
      `${servicesBase(scope)}/${encodeURIComponent(serviceId)}`,
      { method: 'GET', auth: true, signal },
    );
  },

  create(scope: ServiceScope, input: CreateServiceInput) {
    return apiRequest<{ success: true; data: { service: MonitoredServiceDto } }>(
      servicesBase(scope),
      { method: 'POST', auth: true, body: input },
    );
  },

  update(scope: ServiceScope, serviceId: string, input: UpdateServiceInput) {
    return apiRequest<{ success: true; data: { service: MonitoredServiceDto } }>(
      `${servicesBase(scope)}/${encodeURIComponent(serviceId)}`,
      { method: 'PATCH', auth: true, body: input },
    );
  },

  pause(scope: ServiceScope, serviceId: string) {
    return apiRequest<{ success: true; data: { service: MonitoredServiceDto } }>(
      `${servicesBase(scope)}/${encodeURIComponent(serviceId)}/pause`,
      { method: 'POST', auth: true },
    );
  },

  resume(scope: ServiceScope, serviceId: string) {
    return apiRequest<{ success: true; data: { service: MonitoredServiceDto } }>(
      `${servicesBase(scope)}/${encodeURIComponent(serviceId)}/resume`,
      { method: 'POST', auth: true },
    );
  },

  archive(scope: ServiceScope, serviceId: string) {
    return apiRequest<{ success: true; message: string }>(
      `${servicesBase(scope)}/${encodeURIComponent(serviceId)}/archive`,
      { method: 'POST', auth: true },
    );
  },

  checkNow(scope: ServiceScope, serviceId: string) {
    return apiRequest<{
      success: true;
      data: { check: HealthCheckDto; service: MonitoredServiceDto };
    }>(`${servicesBase(scope)}/${encodeURIComponent(serviceId)}/check-now`, {
      method: 'POST',
      auth: true,
      body: {},
    });
  },
};
