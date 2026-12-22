export type HttpProbeMethod = 'GET' | 'HEAD';

export type ServiceStatus = 'UNKNOWN' | 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'PAUSED';

export type CheckOutcome = 'SUCCESS' | 'FAILURE';

export type CheckFailureCategory =
  | 'TIMEOUT'
  | 'CONNECTION_ERROR'
  | 'DNS_ERROR'
  | 'TLS_ERROR'
  | 'UNEXPECTED_STATUS'
  | 'TARGET_DISALLOWED'
  | 'INTERNAL_ERROR';

export interface ApprovedTargetRule {
  protocol: 'http:' | 'https:';
  hostname: string;
  port: number;
  pathname: string;
}

export interface MonitoringPolicyConfig {
  /** Exact approved URLs (protocol + host + port + exact pathname). Empty array denies all targets. */
  approvedTargets: readonly string[];
  /** Explicit flag required to allow loopback (127.0.0.1 / ::1 / localhost) rules in non-production. */
  allowLoopbackTargets: boolean;
  /** True when running in NODE_ENV=production. */
  isProduction?: boolean;
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export type DnsResolver = (hostname: string) => Promise<ResolvedAddress[]>;

export interface AuthorizedTarget {
  canonicalUrl: string;
  protocol: 'http:' | 'https:';
  hostname: string;
  port: number;
  pathname: string;
  resolvedAddress: ResolvedAddress;
}

export interface TargetValidationSuccess {
  allowed: true;
  rule: ApprovedTargetRule;
  canonicalUrl: string;
}

export interface TargetValidationFailure {
  allowed: false;
  reason: string;
  safeErrorMessage: string;
}

export type TargetValidationResult = TargetValidationSuccess | TargetValidationFailure;

export interface HttpProbeRequest {
  targetUrl: string;
  httpMethod: HttpProbeMethod;
  expectedStatusCode: number;
  timeoutMs: number;
  maxResponseBytes?: number;
  policy: MonitoringPolicyConfig;
  resolver?: DnsResolver;
  signal?: AbortSignal;
}

export interface HttpProbeResult {
  outcome: CheckOutcome;
  startedAt: Date;
  completedAt: Date;
  latencyMs: number;
  httpStatusCode: number | null;
  failureCategory: CheckFailureCategory | null;
  safeErrorMessage: string | null;
  /** True when failure reflects the monitoring engine/policy rather than target health. */
  isInternalFailure: boolean;
}

export interface HealthStateInput {
  currentStatus: ServiceStatus;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  failureThreshold: number;
  recoveryThreshold: number;
  outcome: CheckOutcome;
  failureCategory: CheckFailureCategory | null;
  checkedAt: Date;
}

export interface HealthStateTransition {
  applied: boolean;
  nextStatus: ServiceStatus;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  updateLastSuccessfulAt: boolean;
  updateLastFailedAt: boolean;
}
