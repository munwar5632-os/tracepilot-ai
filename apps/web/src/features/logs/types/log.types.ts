export type LogLevel = 'TRACE' | 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';

export const ALL_LOG_LEVELS: readonly LogLevel[] = [
  'TRACE',
  'DEBUG',
  'INFO',
  'WARN',
  'ERROR',
  'FATAL',
];

export type LogTimeRange = '5m' | '15m' | '1h' | '6h' | '24h' | '7d' | 'custom';

export interface LogEntryDto {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  serviceName: string;
  serviceSlug?: string;
  eventId: string | null;
  timestamp: string;
  ingestedAt: string;
  level: LogLevel;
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

export interface LogSeverityCounts {
  total: number;
  TRACE: number;
  DEBUG: number;
  INFO: number;
  WARN: number;
  ERROR: number;
  FATAL: number;
}

export interface LogVolumeBucket {
  bucket: string;
  TRACE: number;
  DEBUG: number;
  INFO: number;
  WARN: number;
  ERROR: number;
  FATAL: number;
  total: number;
}

export interface LogListResponse {
  items: LogEntryDto[];
  nextCursor: string | null;
  hasMore: boolean;
  window: { from: string; to: string };
}

export interface LogSummaryResponse {
  counts: LogSeverityCounts;
  series: LogVolumeBucket[];
  window: { from: string; to: string; bucketSeconds: number };
}

export interface IngestionCredentialDto {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  name: string;
  keyId: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LogFiltersState {
  range: LogTimeRange;
  from?: string;
  to?: string;
  serviceId?: string;
  levels: LogLevel[];
  search: string;
  source: string;
  requestId: string;
  traceId: string;
  httpStatusCode: string;
}
