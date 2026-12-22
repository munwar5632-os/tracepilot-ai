import { apiRequest } from '@/lib/api/client';
import type { ApiSuccess } from '@/types/domain';
import type {
  IncidentDetailDto,
  IncidentDto,
  IncidentRuleDto,
  IncidentRuleType,
  IncidentSeverity,
  IncidentStatus,
} from '@/features/incidents/types/incident.types';

export interface IncidentScope {
  workspaceId: string;
  projectId: string;
  environmentId: string;
}

function incBase(scope: IncidentScope): string {
  return `/api/v1/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}/incidents`;
}

function rulesBase(scope: IncidentScope): string {
  return `/api/v1/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}/incident-rules`;
}

export const incidentsApi = {
  list(
    scope: IncidentScope,
    filters: { status?: IncidentStatus; severity?: IncidentSeverity; serviceId?: string } = {},
    signal?: AbortSignal,
  ) {
    const sp = new URLSearchParams();
    if (filters.status) sp.set('status', filters.status);
    if (filters.severity) sp.set('severity', filters.severity);
    if (filters.serviceId) sp.set('serviceId', filters.serviceId);
    const qs = sp.toString();
    return apiRequest<
      ApiSuccess<{
        items: IncidentDto[];
        summary: Record<IncidentStatus, number>;
      }>
    >(`${incBase(scope)}${qs ? `?${qs}` : ''}`, { method: 'GET', auth: true, signal });
  },

  getById(scope: IncidentScope, incidentId: string, signal?: AbortSignal) {
    return apiRequest<ApiSuccess<{ incident: IncidentDetailDto }>>(
      `${incBase(scope)}/${incidentId}`,
      { method: 'GET', auth: true, signal },
    );
  },

  createManual(
    scope: IncidentScope,
    body: { serviceId: string; title: string; description?: string; severity: IncidentSeverity },
  ) {
    return apiRequest<ApiSuccess<{ incident: IncidentDto }>>(incBase(scope), {
      method: 'POST',
      auth: true,
      body,
    });
  },

  transition(
    scope: IncidentScope,
    incidentId: string,
    action: 'acknowledge' | 'investigate' | 'resolve' | 'reopen',
    body: { expectedVersion?: number; comment?: string },
  ) {
    return apiRequest<ApiSuccess<{ incident: IncidentDto }>>(
      `${incBase(scope)}/${incidentId}/${action}`,
      { method: 'POST', auth: true, body },
    );
  },

  changeSeverity(
    scope: IncidentScope,
    incidentId: string,
    body: { severity: IncidentSeverity; expectedVersion?: number },
  ) {
    return apiRequest<ApiSuccess<{ incident: IncidentDto }>>(
      `${incBase(scope)}/${incidentId}/severity`,
      { method: 'PATCH', auth: true, body },
    );
  },

  addComment(scope: IncidentScope, incidentId: string, comment: string) {
    return apiRequest<ApiSuccess<{ event: unknown }>>(`${incBase(scope)}/${incidentId}/comments`, {
      method: 'POST',
      auth: true,
      body: { comment },
    });
  },

  listRules(scope: IncidentScope, serviceId?: string, signal?: AbortSignal) {
    const qs = serviceId ? `?serviceId=${encodeURIComponent(serviceId)}` : '';
    return apiRequest<ApiSuccess<{ rules: IncidentRuleDto[] }>>(`${rulesBase(scope)}${qs}`, {
      method: 'GET',
      auth: true,
      signal,
    });
  },

  upsertRule(
    scope: IncidentScope,
    body: {
      serviceId: string | null;
      ruleType: IncidentRuleType;
      isEnabled: boolean;
      severity: IncidentSeverity;
      thresholdValue: number;
      evaluationWindowSeconds: number;
      minSampleSize: number;
      consecutiveTriggerWindows: number;
      consecutiveRecoveryWindows: number;
      cooldownSeconds: number;
    },
  ) {
    return apiRequest<ApiSuccess<{ rule: unknown }>>(rulesBase(scope), {
      method: 'PUT',
      auth: true,
      body,
    });
  },

  evaluateNow(scope: IncidentScope) {
    return apiRequest<ApiSuccess<{ evaluated: number; opened: number; resolved: number }>>(
      `${incBase(scope)}/evaluate`,
      { method: 'POST', auth: true },
    );
  },
};
