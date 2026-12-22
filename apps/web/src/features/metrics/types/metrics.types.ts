export type MetricTimeRange = '5m' | '15m' | '1h' | '6h' | '24h' | '7d' | 'custom';

export interface MetricsSummaryDto {
  intervalCount: number;
  observedSeconds: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  status1xx: number;
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  requestsPerSecond: number | null;
  serverErrorRatePercent: number | null;
  clientErrorRatePercent: number | null;
  averageLatencyMs: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  p99LatencyMs: number | null;
  avgCpuPercent: number | null;
  avgMemoryRssBytes: number | null;
  avgMemoryHeapUsedBytes: number | null;
  avgMemoryHeapTotalBytes: number | null;
  histogramCounts: number[];
}

export interface MetricTimeSeriesBucketDto {
  timestamp: string;
  hasData: boolean;
  totalRequests: number | null;
  requestsPerSecond: number | null;
  serverErrorRatePercent: number | null;
  clientErrorRatePercent: number | null;
  status1xx: number | null;
  status2xx: number | null;
  status3xx: number | null;
  status4xx: number | null;
  status5xx: number | null;
  averageLatencyMs: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  p99LatencyMs: number | null;
  avgCpuPercent: number | null;
  avgMemoryRssBytes: number | null;
  avgMemoryHeapUsedBytes: number | null;
  avgMemoryHeapTotalBytes: number | null;
}

export interface ServiceMetricComparisonDto {
  serviceId: string;
  serviceName: string;
  serviceSlug: string;
  monitoringStatus: string;
  hasMetrics: boolean;
  intervalCount: number;
  totalRequests: number;
  requestsPerSecond: number | null;
  averageLatencyMs: number | null;
  p95LatencyMs: number | null;
  p99LatencyMs: number | null;
  serverErrorRatePercent: number | null;
  clientErrorRatePercent: number | null;
  avgCpuPercent: number | null;
  avgMemoryRssBytes: number | null;
  lastReportedAt: string | null;
}

export interface ReportingInstanceDto {
  serviceId: string;
  instanceId: string;
  intervalCount: number;
  lastReportedAt: string | null;
}

export interface MetricsOverviewResponse {
  window: { from: string; to: string; bucketSeconds: number };
  summary: MetricsSummaryDto;
  series: MetricTimeSeriesBucketDto[];
  comparison: ServiceMetricComparisonDto[];
  instances: ReportingInstanceDto[];
}

export interface ServiceMetricsResponse {
  service: { id: string; name: string; slug: string };
  window: { from: string; to: string; bucketSeconds: number };
  summary: MetricsSummaryDto;
  series: MetricTimeSeriesBucketDto[];
  instances: ReportingInstanceDto[];
}
