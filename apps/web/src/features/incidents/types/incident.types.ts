export type IncidentStatus = 'OPEN' | 'ACKNOWLEDGED' | 'INVESTIGATING' | 'RESOLVED';
export type IncidentSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type IncidentRuleType =
  | 'SERVICE_DOWN'
  | 'SERVICE_DEGRADED'
  | 'HIGH_SERVER_ERROR_RATE'
  | 'HIGH_LATENCY'
  | 'ERROR_LOG_BURST'
  | 'HIGH_CPU_USAGE'
  | 'HIGH_MEMORY_USAGE';

export interface IncidentDto {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  serviceName: string;
  ruleType: IncidentRuleType | null;
  instanceId: string | null;
  title: string;
  description: string | null;
  status: IncidentStatus;
  severity: IncidentSeverity;
  source: 'USER' | 'SYSTEM';
  version: number;
  triggerValue: number | null;
  thresholdValue: number | null;
  assignedToUserId: string | null;
  openedAt: string;
  acknowledgedAt: string | null;
  investigatingAt: string | null;
  resolvedAt: string | null;
  reopenedAt: string | null;
  resolutionSummary: string | null;
  updatedAt: string;
}

export interface IncidentTimelineEventDto {
  id: string;
  actorType: 'USER' | 'SYSTEM';
  actorUserId: string | null;
  eventType: string;
  summary: string;
  fromStatus: IncidentStatus | null;
  toStatus: IncidentStatus | null;
  comment: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface IncidentDetailDto extends IncidentDto {
  serviceStatus: string;
  timelineEvents: IncidentTimelineEventDto[];
}

export interface IncidentRuleDto {
  ruleType: IncidentRuleType;
  isEnabled: boolean;
  severity: IncidentSeverity;
  thresholdValue: number;
  evaluationWindowSeconds: number;
  minSampleSize: number;
  consecutiveTriggerWindows: number;
  consecutiveRecoveryWindows: number;
  cooldownSeconds: number;
  unit: string;
  label: string;
  description: string;
  source: 'DEFAULT' | 'ENVIRONMENT' | 'SERVICE_OVERRIDE';
}
