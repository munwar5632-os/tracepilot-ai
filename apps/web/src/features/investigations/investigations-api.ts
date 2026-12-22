import { ApiError } from '@/lib/api/api-error';
import { apiRequest } from '@/lib/api/client';
import type { ApiSuccess } from '@/types/domain';
import type { IncidentScope } from '@/features/incidents/api/incidents.api';
import type { IncidentSeverity, IncidentStatus } from '@/features/incidents/types/incident.types';
import type { InvestigationKnowledge } from '@tracepilot/shared-types';

export type InvestigationStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
export type Confidence = 'LOW' | 'MEDIUM' | 'HIGH';
export interface EvidenceItem {
  id: string;
  type: string;
  timestamp: string | null;
  source: string;
  content: string;
  unit?: string | null;
  requestId?: string | null;
  traceId?: string | null;
}
export interface EvidenceSnapshot {
  incidentId: string;
  title: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  serviceName: string;
  environmentName: string;
  thresholdValue: number | null;
  observedValue: number | null;
  unit: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  missingTelemetry: string[];
  items: EvidenceItem[];
  knowledge?: InvestigationKnowledge;
}
export interface InvestigationResult {
  summary: string;
  observed_facts: { statement: string; evidence_ids: string[] }[];
  probable_causes: {
    hypothesis: string;
    reasoning: string;
    confidence: Confidence;
    evidence_ids: string[];
  }[];
  alternative_explanations: string[];
  recommended_checks: {
    action: string;
    reason: string;
    priority: Confidence;
    evidence_ids: string[];
    runbook_ids?: string[];
  }[];
  missing_information: string[];
  insufficient_evidence: boolean;
  limitations: string[];
}
export interface InvestigationSummary {
  id: string;
  incidentId: string;
  status: InvestigationStatus;
  modelName: string;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  errorCode: string | null;
  evidenceFingerprint: string;
  evidenceSnapshot: EvidenceSnapshot;
}
export interface Investigation extends InvestigationSummary {
  requestedByUserId: string;
  errorMessage: string | null;
  result: InvestigationResult | null;
  provider: string;
  promptVersion: string;
}

export function scopePath(scope: IncidentScope) {
  return `/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}`;
}
export function investigationPath(scope: IncidentScope, incidentId: string, id: string) {
  return `${scopePath(scope)}/incidents/${incidentId}/investigations/${id}`;
}
export const investigationsApi = {
  incident(scope: IncidentScope, incidentId: string, signal?: AbortSignal) {
    return apiRequest<ApiSuccess<{ items: Investigation[]; currentFingerprint: string | null }>>(
      `/api/v1${scopePath(scope)}/incidents/${incidentId}/investigations`,
      { method: 'GET', auth: true, signal },
    );
  },
  history(
    scope: IncidentScope,
    filters: { status?: InvestigationStatus; serviceId?: string },
    signal?: AbortSignal,
  ) {
    const qs = new URLSearchParams();
    if (filters.status) qs.set('status', filters.status);
    if (filters.serviceId) qs.set('serviceId', filters.serviceId);
    return apiRequest<ApiSuccess<{ items: InvestigationSummary[] }>>(
      `/api/v1${scopePath(scope)}/investigations?${qs}`,
      { method: 'GET', auth: true, signal },
    );
  },
  get(scope: IncidentScope, incidentId: string, id: string, signal?: AbortSignal) {
    return apiRequest<ApiSuccess<{ investigation: Investigation; requestedBy: string | null }>>(
      '/api/v1' + investigationPath(scope, incidentId, id),
      { method: 'GET', auth: true, signal },
    );
  },
  create(scope: IncidentScope, incidentId: string) {
    return apiRequest<ApiSuccess<{ investigation: Investigation; deduplicated: boolean }>>(
      `/api/v1${scopePath(scope)}/incidents/${incidentId}/investigations`,
      { method: 'POST', auth: true },
    );
  },
};

export function canPollInvestigation(error: unknown): boolean {
  return !(error instanceof ApiError && [401, 403, 404].includes(error.status));
}
