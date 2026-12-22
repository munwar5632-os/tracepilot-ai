export interface ServiceMonitoringWindowInput {
  startedAt: Date;
  endedAt: Date | null;
  checkIntervalSeconds: number;
  isEnabled: boolean;
}

export interface NextAnchoredSlotInput {
  currentAnchor: Date | null;
  intervalSeconds: number;
  now: Date;
  jitterMaxMs?: number;
  randomFn?: () => number;
}

export interface NextAnchoredSlotResult {
  scheduledAt: Date;
  nextCheckAt: Date;
  missedSlots: number;
}

/**
 * Formats a deterministic BullMQ-safe execution ID containing NO colons.
 * Independent of Redis job retention and uniquely enforced in PostgreSQL.
 */
export function buildScheduledExecutionId(
  serviceId: string,
  configurationVersion: number,
  slotEpochSeconds: number,
): string {
  const safeServiceId = serviceId.toLowerCase();
  return `sched-${safeServiceId}-${configurationVersion}-${Math.floor(slotEpochSeconds)}`;
}

/**
 * Computes the anchored scheduled slot to execute now and the next future check anchor.
 * Avoids cumulative drift by stepping in exact multiples of `intervalSeconds`, and
 * coalesces obsolete missed intervals when the worker was offline so no catch-up flood occurs.
 */
export function computeNextAnchoredSlot(input: NextAnchoredSlotInput): NextAnchoredSlotResult {
  const intervalMs = input.intervalSeconds * 1000;
  const nowMs = input.now.getTime();
  const jitterMaxMs = Math.max(0, Math.min(input.jitterMaxMs ?? 0, Math.floor(intervalMs * 0.1)));
  const jitterMs =
    jitterMaxMs > 0
      ? Math.floor((input.randomFn ? input.randomFn() : Math.random()) * jitterMaxMs)
      : 0;

  if (!input.currentAnchor) {
    return {
      scheduledAt: new Date(nowMs),
      nextCheckAt: new Date(nowMs + intervalMs + jitterMs),
      missedSlots: 0,
    };
  }

  const anchorMs = input.currentAnchor.getTime();
  if (nowMs <= anchorMs + intervalMs) {
    // Normal on-time execution: preserve exact anchor grid.
    return {
      scheduledAt: new Date(anchorMs),
      nextCheckAt: new Date(anchorMs + intervalMs + jitterMs),
      missedSlots: 0,
    };
  }

  // Worker was offline for >= 1 full interval: coalesce obsolete slots to the latest grid slot.
  const elapsedMs = nowMs - anchorMs;
  const elapsedSteps = Math.floor(elapsedMs / intervalMs);
  const latestSlotMs = anchorMs + elapsedSteps * intervalMs;
  const nextAnchorMs = latestSlotMs + intervalMs;

  return {
    scheduledAt: new Date(latestSlotMs),
    nextCheckAt: new Date(nextAnchorMs + jitterMs),
    missedSlots: Math.max(0, elapsedSteps),
  };
}

export interface ExpectedChecksResult {
  /** Slots whose scheduled time + pending grace period has already elapsed. */
  totalExpectedChecks: number;
  /** Slots within [rangeStart, rangeEnd] whose grace window has not elapsed yet. */
  pendingChecks: number;
}

/**
 * Calculates distinct expected eligible scheduled checks across monitoring windows.
 *
 * Time-window convention:
 * - Every enabled monitoring window starts with an immediate scheduled slot at `startedAt`
 *   (slot k=0), followed by anchored slots at `startedAt + k * checkIntervalSeconds`.
 * - Closed windows use half-open `[startedAt, endedAt)` bounds so boundary timestamps
 *   between adjacent interval/pause windows are never double-counted.
 * - Open windows use `[startedAt, effectiveEnd]` and separate slots still inside
 *   `pendingGraceMs` into `pendingChecks` so in-flight checks are not falsely marked missing.
 * - Paused windows, pre-creation time, and post-archive time produce 0 expected slots.
 */
export function computeExpectedCheckAccounting(input: {
  windows: readonly ServiceMonitoringWindowInput[];
  rangeStart: Date;
  rangeEnd: Date;
  serviceCreatedAt: Date;
  serviceArchivedAt: Date | null;
  pendingGraceMs?: number;
  now?: Date;
}): ExpectedChecksResult {
  const effectiveRangeStartMs = Math.max(
    input.rangeStart.getTime(),
    input.serviceCreatedAt.getTime(),
  );
  const effectiveRangeEndMs = Math.min(
    input.rangeEnd.getTime(),
    input.serviceArchivedAt ? input.serviceArchivedAt.getTime() : input.rangeEnd.getTime(),
  );

  if (effectiveRangeEndMs < effectiveRangeStartMs) {
    return { totalExpectedChecks: 0, pendingChecks: 0 };
  }

  const graceMs = Math.max(0, input.pendingGraceMs ?? 0);
  const nowMs = input.now ? input.now.getTime() : effectiveRangeEndMs;
  const dueCutoffMs = Math.min(effectiveRangeEndMs, nowMs - graceMs);

  let totalExpectedChecks = 0;
  let pendingChecks = 0;

  for (const window of input.windows) {
    if (!window.isEnabled || window.checkIntervalSeconds <= 0) continue;

    const intervalMs = window.checkIntervalSeconds * 1000;
    const winAnchorMs = window.startedAt.getTime();
    const isClosed = window.endedAt !== null;
    // Closed windows are half-open [startedAt, endedAt) to prevent boundary double-counting.
    const winMaxMs = isClosed ? window.endedAt!.getTime() - 1 : effectiveRangeEndMs;

    const boundedStartMs = Math.max(winAnchorMs, effectiveRangeStartMs);
    const boundedEndMs = Math.min(winMaxMs, effectiveRangeEndMs);
    if (boundedEndMs < boundedStartMs) continue;

    const kFirst =
      boundedStartMs <= winAnchorMs ? 0 : Math.ceil((boundedStartMs - winAnchorMs) / intervalMs);
    const kLastAll = Math.floor((boundedEndMs - winAnchorMs) / intervalMs);
    if (kLastAll < kFirst) continue;

    const totalSlotsInWindow = kLastAll - kFirst + 1;
    const dueEndMs = Math.min(boundedEndMs, dueCutoffMs);
    const kLastDue =
      dueEndMs < boundedStartMs ? kFirst - 1 : Math.floor((dueEndMs - winAnchorMs) / intervalMs);
    const dueSlotsInWindow = kLastDue >= kFirst ? kLastDue - kFirst + 1 : 0;

    totalExpectedChecks += dueSlotsInWindow;
    pendingChecks += Math.max(0, totalSlotsInWindow - dueSlotsInWindow);
  }

  return { totalExpectedChecks, pendingChecks };
}

/**
 * Convenience helper returning the number of due eligible scheduled checks across windows.
 */
export function computeExpectedChecksFromWindows(input: {
  windows: readonly ServiceMonitoringWindowInput[];
  rangeStart: Date;
  rangeEnd: Date;
  serviceCreatedAt: Date;
  serviceArchivedAt: Date | null;
  pendingGraceMs?: number;
  now?: Date;
}): number {
  return computeExpectedCheckAccounting(input).totalExpectedChecks;
}

/**
 * Deterministic linear-interpolated percentile over a sorted array of numbers.
 */
export function computePercentile(
  sortedValues: readonly number[],
  percentile: number,
): number | null {
  if (sortedValues.length === 0) return null;
  if (sortedValues.length === 1) return Math.round(sortedValues[0]!);
  const clamped = Math.max(0, Math.min(100, percentile));
  const index = (clamped / 100) * (sortedValues.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  const lowVal = sortedValues[lower]!;
  const highVal = sortedValues[upper]!;
  return Math.round(lowVal + (highVal - lowVal) * weight);
}
