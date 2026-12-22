import type { MonitoredService } from '../../generated/prisma/client.js';
import type { MonitoredServiceDto } from './service.types.js';

export function mapMonitoredService(record: MonitoredService): MonitoredServiceDto {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    projectId: record.projectId,
    environmentId: record.environmentId,
    name: record.name,
    slug: record.slug,
    description: record.description,
    serviceType: record.serviceType,
    targetUrl: record.targetUrl,
    httpMethod: record.httpMethod,
    expectedStatusCode: record.expectedStatusCode,
    checkIntervalSeconds: record.checkIntervalSeconds,
    timeoutMs: record.timeoutMs,
    failureThreshold: record.failureThreshold,
    recoveryThreshold: record.recoveryThreshold,
    configurationVersion: record.configurationVersion,
    isEnabled: record.isEnabled,
    currentStatus: record.currentStatus,
    lastCheckedAt: record.lastCheckedAt ? record.lastCheckedAt.toISOString() : null,
    lastSuccessfulAt: record.lastSuccessfulAt ? record.lastSuccessfulAt.toISOString() : null,
    lastFailedAt: record.lastFailedAt ? record.lastFailedAt.toISOString() : null,
    lastLatencyMs: record.lastLatencyMs,
    nextCheckAt: record.nextCheckAt ? record.nextCheckAt.toISOString() : null,
    lastScheduledAt: record.lastScheduledAt ? record.lastScheduledAt.toISOString() : null,
    lastScheduledCheckAt: record.lastScheduledCheckAt
      ? record.lastScheduledCheckAt.toISOString()
      : null,
    consecutiveFailures: record.consecutiveFailures,
    consecutiveSuccesses: record.consecutiveSuccesses,
    createdById: record.createdById,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
