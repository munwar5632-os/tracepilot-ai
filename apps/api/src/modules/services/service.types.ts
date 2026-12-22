import type { HttpMethod, ServiceStatus, ServiceType } from '../../generated/prisma/enums.js';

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
