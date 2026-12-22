import type { CheckFailureCategory, CheckOutcome, ServiceStatus } from './monitoring.types.js';

export const MONITORING_EVENTS_CHANNEL = 'tracepilot:monitoring:events';

export type MonitoringEventType =
  | 'service.created'
  | 'service.updated'
  | 'service.paused'
  | 'service.resumed'
  | 'service.archived'
  | 'health.check.completed'
  | 'service.status.changed';

export interface MonitoringEventPayload {
  serviceName?: string;
  currentStatus?: ServiceStatus;
  previousStatus?: ServiceStatus;
  configurationVersion?: number;
  isEnabled?: boolean;
  checkId?: string;
  executionId?: string;
  triggerType?: 'MANUAL' | 'SCHEDULED';
  outcome?: CheckOutcome;
  failureCategory?: CheckFailureCategory | null;
  httpStatusCode?: number | null;
  latencyMs?: number | null;
  startedAt?: string;
  completedAt?: string;
}

/**
 * Compact, secret-free monitoring event published via Redis Pub/Sub AFTER
 * PostgreSQL transaction commit and forwarded to authorized Socket.IO rooms.
 */
export interface MonitoringRealtimeEvent {
  eventId: string;
  type: MonitoringEventType;
  occurredAt: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  payload: MonitoringEventPayload;
}

export function buildEnvironmentRoom(
  workspaceId: string,
  projectId: string,
  environmentId: string,
): string {
  return `mon:env:${workspaceId}:${projectId}:${environmentId}`;
}

export function buildServiceRoom(
  workspaceId: string,
  projectId: string,
  environmentId: string,
  serviceId: string,
): string {
  return `mon:svc:${workspaceId}:${projectId}:${environmentId}:${serviceId}`;
}

export const LOG_EVENTS_CHANNEL = 'tracepilot:logs:events';

export type LogLevelDto = 'TRACE' | 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';

export interface LogEntryRealtimePayload {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  serviceName: string;
  eventId: string | null;
  timestamp: string;
  ingestedAt: string;
  level: LogLevelDto;
  message: string;
  source: string | null;
  requestId: string | null;
  traceId: string | null;
  spanId: string | null;
  httpMethod: string | null;
  httpRoute: string | null;
  httpStatusCode: number | null;
  durationMs: number | null;
  errorType: string | null;
  stackTrace: string | null;
  metadata: Record<string, unknown> | null;
}

export interface LogRealtimeEvent {
  eventId: string;
  type: 'log.ingested';
  occurredAt: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  payload: LogEntryRealtimePayload;
}

export function buildLogEnvironmentRoom(
  workspaceId: string,
  projectId: string,
  environmentId: string,
): string {
  return `log:env:${workspaceId}:${projectId}:${environmentId}`;
}

export function buildLogServiceRoom(
  workspaceId: string,
  projectId: string,
  environmentId: string,
  serviceId: string,
): string {
  return `log:svc:${workspaceId}:${projectId}:${environmentId}:${serviceId}`;
}

export const METRIC_EVENTS_CHANNEL = 'tracepilot:metrics:events';

export interface MetricRealtimeEvent {
  eventId: string;
  type: 'metric.interval.ingested';
  occurredAt: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  instanceId: string;
  intervalEnd: string;
}

export function buildMetricEnvironmentRoom(
  workspaceId: string,
  projectId: string,
  environmentId: string,
): string {
  return `met:env:${workspaceId}:${projectId}:${environmentId}`;
}

export function buildMetricServiceRoom(
  workspaceId: string,
  projectId: string,
  environmentId: string,
  serviceId: string,
): string {
  return `met:svc:${workspaceId}:${projectId}:${environmentId}:${serviceId}`;
}

export const INCIDENT_EVENTS_CHANNEL = 'tracepilot:incidents:events';

export type IncidentRealtimeEventType =
  'incident.created' | 'incident.updated' | 'incident.resolved' | 'incident.comment.added';

export interface IncidentRealtimeEvent {
  eventId: string;
  type: IncidentRealtimeEventType;
  occurredAt: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  incidentId: string;
  serviceId: string;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'INVESTIGATING' | 'RESOLVED';
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  title: string;
  ruleType?: string | null;
}

export function buildIncidentEnvironmentRoom(
  workspaceId: string,
  projectId: string,
  environmentId: string,
): string {
  return `inc:env:${workspaceId}:${projectId}:${environmentId}`;
}
