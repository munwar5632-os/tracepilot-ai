export type ServiceStatus = 'UNKNOWN' | 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'PAUSED';
export type CheckOutcome = 'SUCCESS' | 'FAILURE';
export type CheckFailureCategory =
  | 'TIMEOUT'
  | 'CONNECTION_ERROR'
  | 'DNS_ERROR'
  | 'TLS_ERROR'
  | 'UNEXPECTED_STATUS'
  | 'TARGET_DISALLOWED'
  | 'INTERNAL_ERROR';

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

export type RealtimeConnectionState = 'offline' | 'connecting' | 'reconnecting' | 'live';

export interface MonitoringSubscriptionScope {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId?: string;
}
