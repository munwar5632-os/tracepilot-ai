export type StatsRange = '5m' | '15m' | '1h' | '6h' | '24h' | '7d' | '30d';
export type TimeSeriesBucket = '15s' | '30s' | '1m' | '5m' | '15m' | '1h' | '1d';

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
  serviceId?: string;
  workspaceId?: string;
  projectId?: string;
  environmentId?: string;
  range: string;
  bucket: string;
  from: string;
  to: string;
  buckets: TimeSeriesBucketDto[];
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

export interface ApprovedTargetsResponse {
  approvedTargets: string[];
  allowLoopbackTargets: boolean;
}
