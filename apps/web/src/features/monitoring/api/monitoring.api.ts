import { apiRequest } from '@/lib/api/client';
import { buildQueryString } from '@/lib/api/query-string';
import type { CursorPage } from '@/types/domain';
import type {
  ApprovedTargetsResponse,
  EnvironmentMonitoringOverviewDto,
  ServiceStatisticsDto,
  ServiceTimeSeriesDto,
  StatsRange,
  TimeSeriesBucket,
} from '@/features/monitoring/types/monitoring.types';
import type { ServiceScope } from '@/features/services/api/services.api';
import type { CheckTriggerType, HealthCheckDto } from '@/features/services/types/service.types';
import type { CheckFailureCategory, CheckOutcome } from '@/lib/realtime/socket.types';

function envMonitoringBase(scope: ServiceScope): string {
  return `/api/v1/workspaces/${encodeURIComponent(scope.workspaceId)}/projects/${encodeURIComponent(scope.projectId)}/environments/${encodeURIComponent(scope.environmentId)}/monitoring`;
}

function serviceBase(scope: ServiceScope, serviceId: string): string {
  return `/api/v1/workspaces/${encodeURIComponent(scope.workspaceId)}/projects/${encodeURIComponent(scope.projectId)}/environments/${encodeURIComponent(scope.environmentId)}/services/${encodeURIComponent(serviceId)}`;
}

export const monitoringApi = {
  getApprovedTargets(scope: ServiceScope, signal?: AbortSignal) {
    return apiRequest<{ success: true; data: ApprovedTargetsResponse }>(
      `${envMonitoringBase(scope)}/approved-targets`,
      { method: 'GET', auth: true, signal },
    );
  },

  getEnvironmentOverview(scope: ServiceScope, range: StatsRange, signal?: AbortSignal) {
    const qs = buildQueryString({ range });
    return apiRequest<{ success: true; data: { overview: EnvironmentMonitoringOverviewDto } }>(
      `${envMonitoringBase(scope)}/overview${qs}`,
      { method: 'GET', auth: true, signal },
    );
  },

  getEnvironmentTimeSeries(
    scope: ServiceScope,
    range: StatsRange,
    bucket?: TimeSeriesBucket,
    signal?: AbortSignal,
  ) {
    const qs = buildQueryString({ range, bucket });
    return apiRequest<{ success: true; data: { timeseries: ServiceTimeSeriesDto } }>(
      `${envMonitoringBase(scope)}/timeseries${qs}`,
      { method: 'GET', auth: true, signal },
    );
  },

  getServiceStatistics(
    scope: ServiceScope,
    serviceId: string,
    range: StatsRange,
    signal?: AbortSignal,
    window?: { from: string; to: string },
  ) {
    const qs = buildQueryString({ range, ...window });
    return apiRequest<{ success: true; data: { statistics: ServiceStatisticsDto } }>(
      `${serviceBase(scope, serviceId)}/statistics${qs}`,
      { method: 'GET', auth: true, signal },
    );
  },

  getServiceTimeSeries(
    scope: ServiceScope,
    serviceId: string,
    range: StatsRange,
    bucket?: TimeSeriesBucket,
    signal?: AbortSignal,
    window?: { from: string; to: string },
  ) {
    const qs = buildQueryString({ range, bucket, ...window });
    return apiRequest<{ success: true; data: { timeseries: ServiceTimeSeriesDto } }>(
      `${serviceBase(scope, serviceId)}/timeseries${qs}`,
      { method: 'GET', auth: true, signal },
    );
  },

  listChecks(
    scope: ServiceScope,
    serviceId: string,
    params: {
      limit?: number;
      cursor?: string | null;
      outcome?: CheckOutcome;
      failureCategory?: CheckFailureCategory;
      triggerType?: CheckTriggerType;
      signal?: AbortSignal;
      from?: string;
      to?: string;
    } = {},
  ) {
    const qs = buildQueryString({
      limit: params.limit ?? 20,
      cursor: params.cursor ?? undefined,
      outcome: params.outcome,
      failureCategory: params.failureCategory,
      triggerType: params.triggerType,
      from: params.from,
      to: params.to,
    });
    return apiRequest<CursorPage<HealthCheckDto>>(`${serviceBase(scope, serviceId)}/checks${qs}`, {
      method: 'GET',
      auth: true,
      signal: params.signal,
    });
  },
};
