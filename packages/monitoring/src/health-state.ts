import type { HealthStateInput, HealthStateTransition } from './monitoring.types.js';

/**
 * Pure, deterministic health state transition calculator.
 *
 * Rules:
 * - Paused services ignore check results.
 * - TARGET_DISALLOWED and INTERNAL_ERROR results do NOT count as target health failures.
 * - UNKNOWN + success -> HEALTHY.
 * - UNKNOWN / HEALTHY / DEGRADED + failure -> DEGRADED, or DOWN once consecutiveFailures >= failureThreshold.
 * - DOWN + success -> remains DOWN until consecutiveSuccesses >= recoveryThreshold, then HEALTHY.
 * - DOWN + failure -> remains DOWN with incremented failure counter.
 */
export function calculateNextHealthState(input: HealthStateInput): HealthStateTransition {
  if (input.currentStatus === 'PAUSED') {
    return {
      applied: false,
      nextStatus: 'PAUSED',
      consecutiveFailures: input.consecutiveFailures,
      consecutiveSuccesses: input.consecutiveSuccesses,
      updateLastSuccessfulAt: false,
      updateLastFailedAt: false,
    };
  }

  if (input.failureCategory === 'INTERNAL_ERROR' || input.failureCategory === 'TARGET_DISALLOWED') {
    return {
      applied: false,
      nextStatus: input.currentStatus,
      consecutiveFailures: input.consecutiveFailures,
      consecutiveSuccesses: input.consecutiveSuccesses,
      updateLastSuccessfulAt: false,
      updateLastFailedAt: false,
    };
  }

  const failureThreshold = Math.max(1, input.failureThreshold);
  const recoveryThreshold = Math.max(1, input.recoveryThreshold);

  if (input.outcome === 'SUCCESS') {
    const nextSuccesses = input.consecutiveSuccesses + 1;
    if (input.currentStatus === 'DOWN') {
      const recovered = nextSuccesses >= recoveryThreshold;
      return {
        applied: true,
        nextStatus: recovered ? 'HEALTHY' : 'DOWN',
        consecutiveFailures: 0,
        consecutiveSuccesses: nextSuccesses,
        updateLastSuccessfulAt: true,
        updateLastFailedAt: false,
      };
    }

    return {
      applied: true,
      nextStatus: 'HEALTHY',
      consecutiveFailures: 0,
      consecutiveSuccesses: nextSuccesses,
      updateLastSuccessfulAt: true,
      updateLastFailedAt: false,
    };
  }

  const nextFailures = input.consecutiveFailures + 1;
  const isDown = input.currentStatus === 'DOWN' || nextFailures >= failureThreshold;

  return {
    applied: true,
    nextStatus: isDown ? 'DOWN' : 'DEGRADED',
    consecutiveFailures: nextFailures,
    consecutiveSuccesses: 0,
    updateLastSuccessfulAt: false,
    updateLastFailedAt: true,
  };
}
