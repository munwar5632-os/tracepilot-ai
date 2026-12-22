import { describe, expect, it } from 'vitest';
import { calculateNextHealthState } from '../src/health-state.js';

const now = new Date('2026-12-20T12:00:00.000Z');

describe('Pure health state transition calculator', () => {
  it('transitions UNKNOWN -> HEALTHY on first success', () => {
    const next = calculateNextHealthState({
      currentStatus: 'UNKNOWN',
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
      failureThreshold: 3,
      recoveryThreshold: 2,
      outcome: 'SUCCESS',
      failureCategory: null,
      checkedAt: now,
    });
    expect(next).toEqual({
      applied: true,
      nextStatus: 'HEALTHY',
      consecutiveFailures: 0,
      consecutiveSuccesses: 1,
      updateLastSuccessfulAt: true,
      updateLastFailedAt: false,
    });
  });

  it('transitions HEALTHY -> DEGRADED -> DOWN based on failureThreshold', () => {
    const fail1 = calculateNextHealthState({
      currentStatus: 'HEALTHY',
      consecutiveFailures: 0,
      consecutiveSuccesses: 5,
      failureThreshold: 3,
      recoveryThreshold: 2,
      outcome: 'FAILURE',
      failureCategory: 'UNEXPECTED_STATUS',
      checkedAt: now,
    });
    expect(fail1.nextStatus).toBe('DEGRADED');
    expect(fail1.consecutiveFailures).toBe(1);
    expect(fail1.consecutiveSuccesses).toBe(0);

    const fail2 = calculateNextHealthState({
      currentStatus: fail1.nextStatus,
      consecutiveFailures: fail1.consecutiveFailures,
      consecutiveSuccesses: fail1.consecutiveSuccesses,
      failureThreshold: 3,
      recoveryThreshold: 2,
      outcome: 'FAILURE',
      failureCategory: 'TIMEOUT',
      checkedAt: now,
    });
    expect(fail2.nextStatus).toBe('DEGRADED');
    expect(fail2.consecutiveFailures).toBe(2);

    const fail3 = calculateNextHealthState({
      currentStatus: fail2.nextStatus,
      consecutiveFailures: fail2.consecutiveFailures,
      consecutiveSuccesses: fail2.consecutiveSuccesses,
      failureThreshold: 3,
      recoveryThreshold: 2,
      outcome: 'FAILURE',
      failureCategory: 'CONNECTION_ERROR',
      checkedAt: now,
    });
    expect(fail3.nextStatus).toBe('DOWN');
    expect(fail3.consecutiveFailures).toBe(3);
  });

  it('keeps DOWN until recoveryThreshold consecutive successes occur', () => {
    const rec1 = calculateNextHealthState({
      currentStatus: 'DOWN',
      consecutiveFailures: 4,
      consecutiveSuccesses: 0,
      failureThreshold: 3,
      recoveryThreshold: 2,
      outcome: 'SUCCESS',
      failureCategory: null,
      checkedAt: now,
    });
    expect(rec1.nextStatus).toBe('DOWN');
    expect(rec1.consecutiveFailures).toBe(0);
    expect(rec1.consecutiveSuccesses).toBe(1);

    const rec2 = calculateNextHealthState({
      currentStatus: rec1.nextStatus,
      consecutiveFailures: rec1.consecutiveFailures,
      consecutiveSuccesses: rec1.consecutiveSuccesses,
      failureThreshold: 3,
      recoveryThreshold: 2,
      outcome: 'SUCCESS',
      failureCategory: null,
      checkedAt: now,
    });
    expect(rec2.nextStatus).toBe('HEALTHY');
    expect(rec2.consecutiveSuccesses).toBe(2);
  });

  it('ignores PAUSED services, INTERNAL_ERROR, and TARGET_DISALLOWED results', () => {
    const paused = calculateNextHealthState({
      currentStatus: 'PAUSED',
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
      failureThreshold: 3,
      recoveryThreshold: 2,
      outcome: 'FAILURE',
      failureCategory: 'CONNECTION_ERROR',
      checkedAt: now,
    });
    expect(paused.applied).toBe(false);
    expect(paused.nextStatus).toBe('PAUSED');

    const internal = calculateNextHealthState({
      currentStatus: 'HEALTHY',
      consecutiveFailures: 0,
      consecutiveSuccesses: 2,
      failureThreshold: 1,
      recoveryThreshold: 2,
      outcome: 'FAILURE',
      failureCategory: 'INTERNAL_ERROR',
      checkedAt: now,
    });
    expect(internal.applied).toBe(false);
    expect(internal.nextStatus).toBe('HEALTHY');

    const policy = calculateNextHealthState({
      currentStatus: 'HEALTHY',
      consecutiveFailures: 0,
      consecutiveSuccesses: 2,
      failureThreshold: 1,
      recoveryThreshold: 2,
      outcome: 'FAILURE',
      failureCategory: 'TARGET_DISALLOWED',
      checkedAt: now,
    });
    expect(policy.applied).toBe(false);
    expect(policy.nextStatus).toBe('HEALTHY');
  });
});
