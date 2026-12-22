import { apiRequest } from '@/lib/api/client';
import type { ApiSuccess } from '@/types/domain';
import type {
  IngestionCredentialDto,
  LogEntryDto,
  LogFiltersState,
  LogListResponse,
  LogSummaryResponse,
} from '@/features/logs/types/log.types';

export interface LogScope {
  workspaceId: string;
  projectId: string;
  environmentId: string;
}

function logsBase(scope: LogScope): string {
  return `/api/v1/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}/logs`;
}

function credBase(scope: LogScope, serviceId: string): string {
  return `/api/v1/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}/services/${serviceId}/ingestion-credentials`;
}

function buildQuery(filters: LogFiltersState, cursor?: string | null, limit = 50): string {
  const params = new URLSearchParams();
  params.set('range', filters.range);
  if (filters.range === 'custom' && filters.from && filters.to) {
    params.set('from', filters.from);
    params.set('to', filters.to);
  }
  if (filters.serviceId) params.set('serviceId', filters.serviceId);
  if (filters.levels.length > 0) params.set('levels', filters.levels.join(','));
  if (filters.search.trim()) params.set('search', filters.search.trim());
  if (filters.source.trim()) params.set('source', filters.source.trim());
  if (filters.requestId.trim()) params.set('requestId', filters.requestId.trim());
  if (filters.traceId.trim()) params.set('traceId', filters.traceId.trim());
  if (filters.httpStatusCode.trim()) params.set('httpStatusCode', filters.httpStatusCode.trim());
  if (cursor) params.set('cursor', cursor);
  if (limit) params.set('limit', String(limit));
  return params.toString();
}

export const logsApi = {
  list(
    scope: LogScope,
    filters: LogFiltersState,
    cursor?: string | null,
    limit = 50,
    signal?: AbortSignal,
  ) {
    const qs = buildQuery(filters, cursor, limit);
    return apiRequest<ApiSuccess<LogListResponse>>(`${logsBase(scope)}?${qs}`, {
      method: 'GET',
      auth: true,
      signal,
    });
  },

  summary(scope: LogScope, filters: LogFiltersState, signal?: AbortSignal) {
    const params = new URLSearchParams(buildQuery(filters, null, 0));
    params.delete('limit');
    return apiRequest<ApiSuccess<LogSummaryResponse>>(
      `${logsBase(scope)}/summary?${params.toString()}`,
      {
        method: 'GET',
        auth: true,
        signal,
      },
    );
  },

  getById(scope: LogScope, logId: string, signal?: AbortSignal) {
    return apiRequest<ApiSuccess<{ log: LogEntryDto }>>(`${logsBase(scope)}/${logId}`, {
      method: 'GET',
      auth: true,
      signal,
    });
  },

  listCredentials(scope: LogScope, serviceId: string, signal?: AbortSignal) {
    return apiRequest<ApiSuccess<{ credentials: IngestionCredentialDto[] }>>(
      credBase(scope, serviceId),
      { method: 'GET', auth: true, signal },
    );
  },

  createCredential(
    scope: LogScope,
    serviceId: string,
    name: string,
    scopes: string[] = ['logs:write'],
  ) {
    return apiRequest<ApiSuccess<{ credential: IngestionCredentialDto; secret: string }>>(
      credBase(scope, serviceId),
      { method: 'POST', auth: true, body: JSON.stringify({ name, scopes }) },
    );
  },

  rotateCredential(scope: LogScope, serviceId: string, credentialId: string) {
    return apiRequest<
      ApiSuccess<{
        revokedCredential: IngestionCredentialDto;
        credential: IngestionCredentialDto;
        secret: string;
      }>
    >(`${credBase(scope, serviceId)}/${credentialId}/rotate`, { method: 'POST', auth: true });
  },

  revokeCredential(scope: LogScope, serviceId: string, credentialId: string) {
    return apiRequest<ApiSuccess<{ credential: IngestionCredentialDto }>>(
      `${credBase(scope, serviceId)}/${credentialId}/revoke`,
      { method: 'POST', auth: true },
    );
  },
};
