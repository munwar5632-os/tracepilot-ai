import { describe, expect, it } from 'vitest';
import {
  buildScheduledExecutionId,
  computeExpectedCheckAccounting,
  computeExpectedChecksFromWindows,
  computeNextAnchoredSlot,
  computePercentile,
} from '../src/scheduling.js';

describe('scheduling helpers', () => {
  it('builds colon-free deterministic BullMQ-safe execution IDs', () => {
    const id = buildScheduledExecutionId('12345678-ABCD-1234-1234-1234567890AB', 3, 1766230000);
    expect(id).toBe('sched-12345678-abcd-1234-1234-1234567890ab-3-1766230000');
    expect(id).not.toContain(':');
  });

  it('anchors next check slot without cumulative drift on normal ticks', () => {
    const anchor = new Date('2026-12-20T12:00:00.000Z');
    const now = new Date('2026-12-20T12:00:03.250Z'); // 3.25s late tick
    const result = computeNextAnchoredSlot({
      currentAnchor: anchor,
      intervalSeconds: 30,
      now,
      jitterMaxMs: 0,
    });

    expect(result.scheduledAt.toISOString()).toBe('2026-12-20T12:00:00.000Z');
    expect(result.nextCheckAt.toISOString()).toBe('2026-12-20T12:00:30.000Z');
    expect(result.missedSlots).toBe(0);
  });

  it('coalesces missed intervals after worker downtime without catch-up flood', () => {
    const anchor = new Date('2026-12-20T12:00:00.000Z');
    const now = new Date('2026-12-20T12:10:05.000Z'); // 10m5s later on 30s interval
    const result = computeNextAnchoredSlot({
      currentAnchor: anchor,
      intervalSeconds: 30,
      now,
      jitterMaxMs: 0,
    });

    expect(result.missedSlots).toBe(20);
    expect(result.scheduledAt.toISOString()).toBe('2026-12-20T12:10:00.000Z');
    expect(result.nextCheckAt.toISOString()).toBe('2026-12-20T12:10:30.000Z');
  });

  it('applies bounded jitter up to 10% of interval', () => {
    const anchor = new Date('2026-12-20T12:00:00.000Z');
    const result = computeNextAnchoredSlot({
      currentAnchor: anchor,
      intervalSeconds: 30,
      now: new Date('2026-12-20T12:00:00.500Z'),
      jitterMaxMs: 10000, // capped at 3000ms (10% of 30s)
      randomFn: () => 0.5,
    });
    expect(result.nextCheckAt.toISOString()).toBe('2026-12-20T12:00:31.500Z');
  });

  it('computes expected checks across interval changes, paused gaps, creation, and archive', () => {
    const createdAt = new Date('2026-12-20T12:00:00.000Z');
    const t1 = new Date('2026-12-20T12:05:00.000Z'); // [00:00, 05:00) at 30s = 10 slots (0..270s)
    const t2 = new Date('2026-12-20T12:15:00.000Z'); // paused = 0 slots
    const t3 = new Date('2026-12-20T12:25:00.000Z'); // [15:00, 25:00] at 60s = 11 slots (0..600s inclusive at archive)

    const expected = computeExpectedChecksFromWindows({
      windows: [
        { startedAt: createdAt, endedAt: t1, checkIntervalSeconds: 30, isEnabled: true },
        { startedAt: t1, endedAt: t2, checkIntervalSeconds: 30, isEnabled: false },
        { startedAt: t2, endedAt: null, checkIntervalSeconds: 60, isEnabled: true },
      ],
      rangeStart: new Date('2026-12-20T11:00:00.000Z'), // before creation
      rangeEnd: new Date('2026-12-20T13:00:00.000Z'), // after archive
      serviceCreatedAt: createdAt,
      serviceArchivedAt: t3,
    });

    expect(expected).toBe(21);
  });

  it('matches exact Phase 4B create -> pause -> resume -> restart demo window slots (9 expected == 9 completed)', () => {
    const w1Start = new Date('2026-12-20T12:24:46.725Z');
    const w1End = new Date('2026-12-20T12:26:21.545Z'); // 7 checks (t=0,15,30,45,60,75,90)
    const w3Start = new Date('2026-12-20T12:26:39.685Z'); // 2 checks (t=0,15)
    const rangeEnd = new Date('2026-12-20T12:26:56.037Z');

    const acct = computeExpectedCheckAccounting({
      windows: [
        { startedAt: w1Start, endedAt: w1End, checkIntervalSeconds: 15, isEnabled: true },
        { startedAt: w1End, endedAt: w3Start, checkIntervalSeconds: 15, isEnabled: false },
        { startedAt: w3Start, endedAt: null, checkIntervalSeconds: 15, isEnabled: true },
      ],
      rangeStart: new Date('2026-12-20T11:26:56.037Z'),
      rangeEnd,
      serviceCreatedAt: w1Start,
      serviceArchivedAt: null,
      pendingGraceMs: 0,
      now: rangeEnd,
    });

    expect(acct.totalExpectedChecks).toBe(9);
    expect(acct.pendingChecks).toBe(0);
  });

  it('handles mid-window range start and separates due vs pending checks within grace window', () => {
    const winStart = new Date('2026-12-20T12:00:00.000Z');
    const acct = computeExpectedCheckAccounting({
      windows: [{ startedAt: winStart, endedAt: null, checkIntervalSeconds: 30, isEnabled: true }],
      rangeStart: new Date('2026-12-20T12:01:10.000Z'), // skips 0, 30, 60; first slot = 90s
      rangeEnd: new Date('2026-12-20T12:02:02.000Z'), // slots: 90s (due), 120s (pending inside 10s grace)
      serviceCreatedAt: winStart,
      serviceArchivedAt: null,
      pendingGraceMs: 10_000,
      now: new Date('2026-12-20T12:02:02.000Z'),
    });

    expect(acct.totalExpectedChecks).toBe(1);
    expect(acct.pendingChecks).toBe(1);
  });

  it('never undercounts slots for reported 4C screenshot cases (2/2, 3/3, 5/5, 6/6 <= 100%)', () => {
    const start = new Date('2026-12-20T15:21:49.000Z');
    const cases = [
      { checks: 2, elapsedMs: 18_751 }, // degraded (06)
      { checks: 3, elapsedMs: 33_124 }, // down (07)
      { checks: 5, elapsedMs: 65_028 }, // recovered (08)
      { checks: 6, elapsedMs: 78_000 }, // mobile details (16)
    ];

    for (const c of cases) {
      const to = new Date(start.getTime() + c.elapsedMs);
      const acct = computeExpectedCheckAccounting({
        windows: [{ startedAt: start, endedAt: null, checkIntervalSeconds: 15, isEnabled: true }],
        rangeStart: new Date(to.getTime() - 3600_000),
        rangeEnd: to,
        serviceCreatedAt: start,
        serviceArchivedAt: null,
        pendingGraceMs: 0,
        now: to,
      });
      expect(acct.totalExpectedChecks).toBe(c.checks);
      expect(c.checks / acct.totalExpectedChecks).toBe(1);
    }
  });

  it('computes deterministic percentiles and returns null for empty input', () => {
    expect(computePercentile([], 95)).toBeNull();
    expect(computePercentile([42], 50)).toBe(42);
    expect(computePercentile([10, 20, 30, 40, 100], 50)).toBe(30);
    expect(computePercentile([10, 20, 30, 40, 100], 95)).toBe(88);
    expect(computePercentile([10, 20, 30, 40, 100], 99)).toBe(98);
  });
});
