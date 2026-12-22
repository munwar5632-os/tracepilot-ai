import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INCIDENT_RULES,
  evaluateRuleWindow,
} from '../src/modules/incidents/incident-rules.js';
import {
  canTransitionIncidentStatus,
  getAllowedNextStatuses,
} from '../src/modules/incidents/incident-state-machine.js';

describe('Phase 7 incident state machine', () => {
  it('permits valid transitions and strictly rejects invalid ones', () => {
    expect(canTransitionIncidentStatus('OPEN', 'ACKNOWLEDGED')).toBe(true);
    expect(canTransitionIncidentStatus('OPEN', 'INVESTIGATING')).toBe(true);
    expect(canTransitionIncidentStatus('OPEN', 'RESOLVED')).toBe(true);
    expect(canTransitionIncidentStatus('ACKNOWLEDGED', 'INVESTIGATING')).toBe(true);
    expect(canTransitionIncidentStatus('INVESTIGATING', 'RESOLVED')).toBe(true);
    expect(canTransitionIncidentStatus('RESOLVED', 'OPEN')).toBe(true);

    expect(canTransitionIncidentStatus('RESOLVED', 'ACKNOWLEDGED')).toBe(false);
    expect(canTransitionIncidentStatus('RESOLVED', 'INVESTIGATING')).toBe(false);
    expect(canTransitionIncidentStatus('OPEN', 'OPEN')).toBe(false);
    expect(getAllowedNextStatuses('RESOLVED')).toEqual(['OPEN']);
  });
});

describe('Phase 7 deterministic rule engine', () => {
  const errRule = { ...DEFAULT_INCIDENT_RULES.HIGH_SERVER_ERROR_RATE, source: 'DEFAULT' as const };
  const t0 = new Date('2026-12-21T05:00:00.000Z');
  const t1 = new Date('2026-12-21T05:01:00.000Z');
  const t2 = new Date('2026-12-21T05:02:00.000Z');
  const t3 = new Date('2026-12-21T05:03:00.000Z');

  it('skips disabled rules, duplicate windows, and insufficient sample sizes', () => {
    const disabled = evaluateRuleWindow({
      rule: { ...errRule, isEnabled: false },
      windowEnd: t0,
      lastEvaluatedWindowEnd: null,
      consecutiveBreaches: 0,
      consecutiveRecoveries: 0,
      lastTriggeredAt: null,
      hasActiveIncident: false,
      observedValue: 50,
      sampleSize: 100,
      now: t0,
    });
    expect(disabled.action).toBe('SKIP_DISABLED');

    const dup = evaluateRuleWindow({
      rule: errRule,
      windowEnd: t0,
      lastEvaluatedWindowEnd: t0,
      consecutiveBreaches: 1,
      consecutiveRecoveries: 0,
      lastTriggeredAt: null,
      hasActiveIncident: false,
      observedValue: 50,
      sampleSize: 100,
      now: t0,
    });
    expect(dup.action).toBe('SKIP_DUPLICATE_WINDOW');
    expect(dup.nextConsecutiveBreaches).toBe(1);

    const lowSample = evaluateRuleWindow({
      rule: errRule,
      windowEnd: t1,
      lastEvaluatedWindowEnd: t0,
      consecutiveBreaches: 1,
      consecutiveRecoveries: 0,
      lastTriggeredAt: null,
      hasActiveIncident: false,
      observedValue: 100,
      sampleSize: 5, // below minSampleSize 20
      now: t1,
    });
    expect(lowSample.action).toBe('SKIP_INSUFFICIENT_DATA');
    expect(lowSample.nextConsecutiveBreaches).toBe(1);
  });

  it('opens after consecutive breaching windows, respects cooldown, and auto-resolves after recovery windows', () => {
    const b1 = evaluateRuleWindow({
      rule: errRule,
      windowEnd: t0,
      lastEvaluatedWindowEnd: null,
      consecutiveBreaches: 0,
      consecutiveRecoveries: 0,
      lastTriggeredAt: null,
      hasActiveIncident: false,
      observedValue: 15,
      sampleSize: 40,
      now: t0,
    });
    expect(b1.action).toBe('BREACH_COUNTED');
    expect(b1.nextConsecutiveBreaches).toBe(1);

    const b2 = evaluateRuleWindow({
      rule: errRule,
      windowEnd: t1,
      lastEvaluatedWindowEnd: t0,
      consecutiveBreaches: b1.nextConsecutiveBreaches,
      consecutiveRecoveries: 0,
      lastTriggeredAt: null,
      hasActiveIncident: false,
      observedValue: 18,
      sampleSize: 40,
      now: t1,
    });
    expect(b2.action).toBe('OPEN_INCIDENT');

    // Recovery still counts even while an incident is active/acknowledged
    const r1 = evaluateRuleWindow({
      rule: errRule,
      windowEnd: t2,
      lastEvaluatedWindowEnd: t1,
      consecutiveBreaches: 0,
      consecutiveRecoveries: 0,
      lastTriggeredAt: t1,
      hasActiveIncident: true,
      observedValue: 1,
      sampleSize: 40,
      now: t2,
    });
    expect(r1.action).toBe('RECOVERY_COUNTED');

    const r2 = evaluateRuleWindow({
      rule: errRule,
      windowEnd: t3,
      lastEvaluatedWindowEnd: t2,
      consecutiveBreaches: 0,
      consecutiveRecoveries: r1.nextConsecutiveRecoveries,
      lastTriggeredAt: t1,
      hasActiveIncident: true,
      observedValue: 0,
      sampleSize: 40,
      now: t3,
    });
    expect(r2.action).toBe('RESOLVE_INCIDENT');
  });

  it('never causes false recovery on missing telemetry and enforces manual resolution cooldown', () => {
    const missing = evaluateRuleWindow({
      rule: errRule,
      windowEnd: t2,
      lastEvaluatedWindowEnd: t1,
      consecutiveBreaches: 0,
      consecutiveRecoveries: 1,
      lastTriggeredAt: t0,
      hasActiveIncident: true,
      observedValue: null,
      sampleSize: 0,
      now: t2,
    });
    expect(missing.action).toBe('SKIP_INSUFFICIENT_DATA');
    expect(missing.nextConsecutiveRecoveries).toBe(1);

    const cooled = evaluateRuleWindow({
      rule: { ...errRule, cooldownSeconds: 300, consecutiveTriggerWindows: 1 },
      windowEnd: t2,
      lastEvaluatedWindowEnd: t1,
      consecutiveBreaches: 0,
      consecutiveRecoveries: 0,
      lastTriggeredAt: t1, // only 60s ago (< 300s cooldown)
      hasActiveIncident: false,
      observedValue: 50,
      sampleSize: 50,
      now: t2,
    });
    expect(cooled.action).not.toBe('OPEN_INCIDENT');
  });

  it('covers defaults and evaluation invariants for all seven built-in rule types', () => {
    const types = Object.keys(DEFAULT_INCIDENT_RULES) as Array<keyof typeof DEFAULT_INCIDENT_RULES>;
    expect(types).toHaveLength(7);
    for (const key of types) {
      const rule = { ...DEFAULT_INCIDENT_RULES[key], isEnabled: true, source: 'DEFAULT' as const };
      const res = evaluateRuleWindow({
        rule,
        windowEnd: t0,
        lastEvaluatedWindowEnd: null,
        consecutiveBreaches: rule.consecutiveTriggerWindows - 1,
        consecutiveRecoveries: 0,
        lastTriggeredAt: null,
        hasActiveIncident: false,
        observedValue: rule.thresholdValue + 1,
        sampleSize: rule.minSampleSize,
        now: t0,
      });
      expect(res.action).toBe('OPEN_INCIDENT');
    }
  });
});
