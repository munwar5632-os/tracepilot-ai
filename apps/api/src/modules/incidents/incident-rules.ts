export const INCIDENT_RULE_TYPES = [
  'SERVICE_DOWN',
  'SERVICE_DEGRADED',
  'HIGH_SERVER_ERROR_RATE',
  'HIGH_LATENCY',
  'ERROR_LOG_BURST',
  'HIGH_CPU_USAGE',
  'HIGH_MEMORY_USAGE',
] as const;

export type IncidentRuleTypeValue = (typeof INCIDENT_RULE_TYPES)[number];
export type IncidentSeverityValue = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface EffectiveIncidentRule {
  ruleType: IncidentRuleTypeValue;
  isEnabled: boolean;
  severity: IncidentSeverityValue;
  thresholdValue: number;
  evaluationWindowSeconds: number;
  minSampleSize: number;
  consecutiveTriggerWindows: number;
  consecutiveRecoveryWindows: number;
  cooldownSeconds: number;
  unit: string;
  label: string;
  description: string;
  source: 'DEFAULT' | 'ENVIRONMENT' | 'SERVICE_OVERRIDE';
}

/**
 * Documented built-in defaults suitable for local development and demonstrations.
 * Service-specific overrides take precedence over environment defaults, which take
 * precedence over these built-in defaults.
 */
export const DEFAULT_INCIDENT_RULES: Readonly<
  Record<IncidentRuleTypeValue, Omit<EffectiveIncidentRule, 'source'>>
> = Object.freeze({
  SERVICE_DOWN: {
    ruleType: 'SERVICE_DOWN',
    isEnabled: true,
    severity: 'CRITICAL',
    thresholdValue: 1,
    evaluationWindowSeconds: 60,
    minSampleSize: 1,
    consecutiveTriggerWindows: 1,
    consecutiveRecoveryWindows: 1,
    cooldownSeconds: 60,
    unit: 'state',
    label: 'Service down',
    description: 'Opens when a service transitions to DOWN via confirmed scheduled health checks.',
  },
  SERVICE_DEGRADED: {
    ruleType: 'SERVICE_DEGRADED',
    isEnabled: true,
    severity: 'MEDIUM',
    thresholdValue: 1,
    evaluationWindowSeconds: 60,
    minSampleSize: 1,
    consecutiveTriggerWindows: 2,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 180,
    unit: 'windows',
    label: 'Service degraded',
    description: 'Opens when a service remains DEGRADED across consecutive evaluation windows.',
  },
  HIGH_SERVER_ERROR_RATE: {
    ruleType: 'HIGH_SERVER_ERROR_RATE',
    isEnabled: true,
    severity: 'HIGH',
    thresholdValue: 10,
    evaluationWindowSeconds: 60,
    minSampleSize: 20,
    consecutiveTriggerWindows: 2,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 300,
    unit: '%',
    label: 'High HTTP 5xx error rate',
    description:
      'Triggers when HTTP 5xx error rate meets or exceeds threshold with minimum requests.',
  },
  HIGH_LATENCY: {
    ruleType: 'HIGH_LATENCY',
    isEnabled: true,
    severity: 'MEDIUM',
    thresholdValue: 1000,
    evaluationWindowSeconds: 60,
    minSampleSize: 20,
    consecutiveTriggerWindows: 2,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 300,
    unit: 'ms',
    label: 'High P95 latency',
    description: 'Triggers when mergeable histogram P95 latency meets or exceeds threshold.',
  },
  ERROR_LOG_BURST: {
    ruleType: 'ERROR_LOG_BURST',
    isEnabled: true,
    severity: 'HIGH',
    thresholdValue: 10,
    evaluationWindowSeconds: 60,
    minSampleSize: 1,
    consecutiveTriggerWindows: 1,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 180,
    unit: 'logs',
    label: 'Error log burst',
    description:
      'Triggers when ERROR or FATAL structured log count hits threshold within the window.',
  },
  HIGH_CPU_USAGE: {
    ruleType: 'HIGH_CPU_USAGE',
    isEnabled: false,
    severity: 'HIGH',
    thresholdValue: 85,
    evaluationWindowSeconds: 60,
    minSampleSize: 1,
    consecutiveTriggerWindows: 3,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 300,
    unit: '% (1-core)',
    label: 'High process CPU usage',
    description:
      'Disabled by default. Evaluates single-core equivalent CPU% per reporting instance.',
  },
  HIGH_MEMORY_USAGE: {
    ruleType: 'HIGH_MEMORY_USAGE',
    isEnabled: false,
    severity: 'HIGH',
    thresholdValue: 512,
    evaluationWindowSeconds: 60,
    minSampleSize: 1,
    consecutiveTriggerWindows: 3,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 300,
    unit: 'MB RSS',
    label: 'High process memory (RSS)',
    description: 'Disabled by default. Evaluates absolute RSS megabytes per reporting instance.',
  },
});

export interface WindowEvaluationInput {
  rule: EffectiveIncidentRule;
  windowEnd: Date;
  lastEvaluatedWindowEnd: Date | null;
  consecutiveBreaches: number;
  consecutiveRecoveries: number;
  lastTriggeredAt: Date | null;
  hasActiveIncident: boolean;
  /** `null` means missing telemetry or insufficient sample size (do NOT breach or recover!). */
  observedValue: number | null;
  sampleSize: number;
  now: Date;
}

export type WindowEvaluationAction =
  | 'SKIP_DUPLICATE_WINDOW'
  | 'SKIP_DISABLED'
  | 'SKIP_INSUFFICIENT_DATA'
  | 'BREACH_COUNTED'
  | 'OPEN_INCIDENT'
  | 'RECOVERY_COUNTED'
  | 'RESOLVE_INCIDENT'
  | 'NOOP';

export interface WindowEvaluationOutcome {
  action: WindowEvaluationAction;
  nextConsecutiveBreaches: number;
  nextConsecutiveRecoveries: number;
  nextLastEvaluatedWindowEnd: Date;
}

/**
 * Pure deterministic window evaluator.
 * - Never double-counts repeated evaluations of the same `windowEnd`.
 * - Missing telemetry or sampleSize < minSampleSize neither triggers nor resolves incidents.
 * - Respects cooldown periods when opening new incidents.
 * - Never suppresses ongoing evaluation even when an incident is ACKNOWLEDGED.
 */
export function evaluateRuleWindow(input: WindowEvaluationInput): WindowEvaluationOutcome {
  const { rule, windowEnd, lastEvaluatedWindowEnd, observedValue, sampleSize, now } = input;

  if (!rule.isEnabled) {
    return {
      action: 'SKIP_DISABLED',
      nextConsecutiveBreaches: input.consecutiveBreaches,
      nextConsecutiveRecoveries: input.consecutiveRecoveries,
      nextLastEvaluatedWindowEnd: lastEvaluatedWindowEnd ?? windowEnd,
    };
  }

  if (lastEvaluatedWindowEnd && windowEnd.getTime() <= lastEvaluatedWindowEnd.getTime()) {
    return {
      action: 'SKIP_DUPLICATE_WINDOW',
      nextConsecutiveBreaches: input.consecutiveBreaches,
      nextConsecutiveRecoveries: input.consecutiveRecoveries,
      nextLastEvaluatedWindowEnd: lastEvaluatedWindowEnd,
    };
  }

  if (observedValue === null || sampleSize < rule.minSampleSize) {
    return {
      action: 'SKIP_INSUFFICIENT_DATA',
      nextConsecutiveBreaches: input.consecutiveBreaches,
      nextConsecutiveRecoveries: input.consecutiveRecoveries,
      nextLastEvaluatedWindowEnd: windowEnd,
    };
  }

  const isBreach = observedValue >= rule.thresholdValue;

  if (isBreach) {
    const nextBreaches = input.consecutiveBreaches + 1;
    const inCooldown =
      input.lastTriggeredAt !== null &&
      now.getTime() - input.lastTriggeredAt.getTime() < rule.cooldownSeconds * 1000;

    if (!input.hasActiveIncident && nextBreaches >= rule.consecutiveTriggerWindows && !inCooldown) {
      return {
        action: 'OPEN_INCIDENT',
        nextConsecutiveBreaches: nextBreaches,
        nextConsecutiveRecoveries: 0,
        nextLastEvaluatedWindowEnd: windowEnd,
      };
    }
    return {
      action: 'BREACH_COUNTED',
      nextConsecutiveBreaches: nextBreaches,
      nextConsecutiveRecoveries: 0,
      nextLastEvaluatedWindowEnd: windowEnd,
    };
  }

  // Healthy window
  const nextRecoveries = input.consecutiveRecoveries + 1;
  if (input.hasActiveIncident && nextRecoveries >= rule.consecutiveRecoveryWindows) {
    return {
      action: 'RESOLVE_INCIDENT',
      nextConsecutiveBreaches: 0,
      nextConsecutiveRecoveries: nextRecoveries,
      nextLastEvaluatedWindowEnd: windowEnd,
    };
  }

  return {
    action: input.hasActiveIncident ? 'RECOVERY_COUNTED' : 'NOOP',
    nextConsecutiveBreaches: 0,
    nextConsecutiveRecoveries: nextRecoveries,
    nextLastEvaluatedWindowEnd: windowEnd,
  };
}
