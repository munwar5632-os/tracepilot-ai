import type { HealthCheck } from '../../generated/prisma/client.js';
import type { HealthCheckDto } from './health-check.types.js';

export function mapHealthCheck(record: HealthCheck): HealthCheckDto {
  return {
    id: record.id,
    serviceId: record.serviceId,
    configurationVersion: record.configurationVersion,
    executionId: record.executionId,
    triggerType: record.triggerType,
    scheduledAt: record.scheduledAt ? record.scheduledAt.toISOString() : null,
    startedAt: record.startedAt.toISOString(),
    completedAt: record.completedAt.toISOString(),
    latencyMs: record.latencyMs,
    httpStatusCode: record.httpStatusCode,
    outcome: record.outcome,
    failureCategory: record.failureCategory,
    safeErrorMessage: record.safeErrorMessage,
    createdAt: record.createdAt.toISOString(),
  };
}
