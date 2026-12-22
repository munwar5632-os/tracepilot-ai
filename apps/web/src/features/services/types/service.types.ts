import type {
  CheckFailureCategory,
  CheckOutcome,
  ServiceStatus,
} from '@/lib/realtime/socket.types';

export type ServiceType = 'HTTP_API' | 'WEB_APPLICATION' | 'HEALTH_ENDPOINT';
export type HttpMethod = 'GET' | 'HEAD';
export type CheckTriggerType = 'MANUAL' | 'SCHEDULED';

export interface MonitoredServiceDto {
  id: string;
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
  configurationVersion: number;
  isEnabled: boolean;
  currentStatus: ServiceStatus;
  lastCheckedAt: string | null;
  lastSuccessfulAt: string | null;
  lastFailedAt: string | null;
  lastLatencyMs: number | null;
  nextCheckAt: string | null;
  lastScheduledAt: string | null;
  lastScheduledCheckAt: string | null;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HealthCheckDto {
  id: string;
  serviceId: string;
  configurationVersion: number;
  executionId: string;
  triggerType: CheckTriggerType;
  scheduledAt: string | null;
  startedAt: string;
  completedAt: string;
  latencyMs: number;
  httpStatusCode: number | null;
  outcome: CheckOutcome;
  failureCategory: CheckFailureCategory | null;
  safeErrorMessage: string | null;
  createdAt: string;
}

export interface CreateServiceInput {
  name: string;
  slug?: string;
  description?: string | null;
  serviceType: ServiceType;
  targetUrl: string;
  httpMethod: HttpMethod;
  expectedStatusCode: number;
  checkIntervalSeconds: number;
  timeoutMs: number;
  failureThreshold: number;
  recoveryThreshold: number;
}

export interface UpdateServiceInput {
  name?: string;
  description?: string | null;
  serviceType?: ServiceType;
  targetUrl?: string;
  httpMethod?: HttpMethod;
  expectedStatusCode?: number;
  checkIntervalSeconds?: number;
  timeoutMs?: number;
  failureThreshold?: number;
  recoveryThreshold?: number;
}
