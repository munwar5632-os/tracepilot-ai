import { apiRequest } from '@/lib/api/client';
import type { ApiSuccess } from '@/types/domain';
import type {
  MetricTimeRange,
  MetricsOverviewResponse,
  ServiceMetricsResponse,
} from '@/features/metrics/types/metrics.types';

export interface MetricsScope {
  workspaceId: string;
  projectId: string;
  environmentId: string;
}

export interface MetricsQueryParams {
  range: MetricTimeRange;
  from?: string;
  to?: string;
  serviceId?: string;
  instanceId?: string;
}

function buildQs(params: MetricsQueryParams): string {
  const sp = new URLSearchParams();
  sp.set('range', params.range);
  if (params.range === 'custom' && params.from && params.to) {
    sp.set('from', params.from);
    sp.set('to', params.to);
  }
  if (params.serviceId) sp.set('serviceId', params.serviceId);
  if (params.instanceId) sp.set('instanceId', params.instanceId);
  return sp.toString();
}

export const metricsApi = {
  getOverview(scope: MetricsScope, params: MetricsQueryParams, signal?: AbortSignal) {
    return apiRequest<ApiSuccess<MetricsOverviewResponse>>(
      `/api/v1/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}/metrics/overview?${buildQs(params)}`,
      { method: 'GET', auth: true, signal },
    );
  },

  getServiceMetrics(
    scope: MetricsScope,
    serviceId: string,
    params: Omit<MetricsQueryParams, 'serviceId'>,
    signal?: AbortSignal,
  ) {
    return apiRequest<ApiSuccess<ServiceMetricsResponse>>(
      `/api/v1/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}/services/${serviceId}/metrics?${buildQs({ range: params.range, instanceId: params.instanceId })}`,
      { method: 'GET', auth: true, signal },
    );
  },
};
