import type {
  CheckFailureCategory,
  CheckOutcome,
  CheckTriggerType,
  ServiceStatus,
} from '../../generated/prisma/enums.js';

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

export interface CheckAggregateDto {
  totalChecks: number;
  successfulChecks: number;
  failedChecks: number;
  averageLatencyMs: number | null;
  checkSuccessPercentage: number | null;
}

export interface ServiceHealthSummaryDto {
  serviceId: string;
  currentStatus: ServiceStatus;
  isEnabled: boolean;
  lastCheckedAt: string | null;
  lastSuccessfulAt: string | null;
  lastFailedAt: string | null;
  lastLatencyMs: number | null;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  totalEligibleChecks: number;
  successfulChecks: number;
  failedChecks: number;
  averageLatencyMs: number | null;
  checkSuccessPercentage: number | null;
  hasSufficientData: boolean;
  manual: CheckAggregateDto;
  scheduled: CheckAggregateDto;
}

export interface ServiceStatisticsDto {
  serviceId: string;
  range: string;
  from: string;
  to: string;
  methodology: 'observed_scheduled_checks';
  hasSufficientData: boolean;
  totalExpectedChecks: number;
  pendingChecks: number;
  totalCompletedChecks: number;
  successfulChecks: number;
  failedChecks: number;
  missingChecks: number;
  monitoringCoveragePercentage: number | null;
  scheduledSuccessPercentage: number | null;
  averageLatencyMs: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  p99LatencyMs: number | null;
  lastSuccessfulAt: string | null;
  lastFailedAt: string | null;
  currentConsecutiveFailures: number;
}

export interface EnvironmentMonitoringOverviewDto {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  range: string;
  from: string;
  to: string;
  counts: {
    total: number;
    healthy: number;
    degraded: number;
    down: number;
    paused: number;
    unknown: number;
  };
  scheduledSuccessPercentage: number | null;
  averageLatencyMs: number | null;
  p95LatencyMs: number | null;
  totalCompletedChecks: number;
  successfulChecks: number;
  failedChecks: number;
  hasSufficientData: boolean;
  lastCheckedAt: string | null;
}

export interface TimeSeriesBucketDto {
  timestamp: string;
  successfulChecks: number;
  failedChecks: number;
  totalChecks: number;
  averageLatencyMs: number | null;
  p95LatencyMs: number | null;
  successPercentage: number | null;
  monitoringCoverage: boolean;
}

export interface ServiceTimeSeriesDto {
  serviceId: string;
  range: string;
  bucket: string;
  from: string;
  to: string;
  buckets: TimeSeriesBucketDto[];
}
