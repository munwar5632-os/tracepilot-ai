import type {
  CheckFailureCategory,
  CheckOutcome,
  HttpProbeMethod,
  ServiceStatus,
} from '@tracepilot/monitoring';

export interface ScheduledCheckJobPayload {
  serviceId: string;
  configurationVersion: number;
  scheduledAt: string;
  executionId: string;
}

export interface MonitoringControlJobPayload {
  triggeredAt: string;
}

export interface ClaimedDueService {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  configurationVersion: number;
  checkIntervalSeconds: number;
  nextCheckAt: Date | null;
}

export interface ExecutableServiceRecord {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  targetUrl: string;
  httpMethod: HttpProbeMethod;
  expectedStatusCode: number;
  checkIntervalSeconds: number;
  timeoutMs: number;
  failureThreshold: number;
  recoveryThreshold: number;
  configurationVersion: number;
  isEnabled: boolean;
  currentStatus: ServiceStatus;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  archivedAt: Date | null;
  projectArchivedAt: Date | null;
  workspaceArchivedAt: Date | null;
}

export interface ScheduledCheckResult {
  executionId: string;
  serviceId: string;
  status:
    'completed' | 'skipped_inactive' | 'skipped_stale' | 'skipped_duplicate' | 'skipped_policy';
  outcome?: CheckOutcome;
  failureCategory?: CheckFailureCategory | null;
  httpStatusCode?: number | null;
  latencyMs?: number;
  nextServiceStatus?: ServiceStatus;
  schedulingDelayMs?: number;
}

export interface MonitoringDispatchResult {
  claimed: number;
  dispatched: number;
  skippedExisting: number;
  releasedOnError: number;
  missedSlotsCoalesced: number;
}

export interface RetentionCleanupResult {
  deletedCount: number;
  batches: number;
  cutoffIso: string;
}

export interface MonitoringDiagnostics {
  enabled: boolean;
  status: 'HEALTHY' | 'DEGRADED' | 'DISABLED';
  schedulerStatus: 'HEALTHY' | 'STALE' | 'MISSING' | 'DISABLED';
  workerStatus: 'HEALTHY' | 'STALE' | 'MISSING' | 'DISABLED';
  lastSchedulerRunAt: string | null;
  lastSchedulerDispatched: number | null;
  lastWorkerProcessedAt: string | null;
  lastWorkerSchedulingDelayMs: number | null;
  queueName: string;
  controlQueueName: string;
  pendingJobs: number;
  activeJobs: number;
  delayedJobs: number;
  failedJobs: number;
  completedJobs: number;
  registeredSchedulers: number;
  checkedAt: string;
  issues: string[];
}
