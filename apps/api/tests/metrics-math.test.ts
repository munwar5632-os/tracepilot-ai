import { describe, expect, it } from 'vitest';
import {
  aggregateMetricIntervals,
  computeHistogramQuantile,
  DEFAULT_LATENCY_BOUNDS_MS,
} from '../src/modules/metrics/metrics-math.js';

function makeCounts(overrides: Record<number, number>): number[] {
  const arr = new Array<number>(DEFAULT_LATENCY_BOUNDS_MS.length + 1).fill(0);
  for (const [k, v] of Object.entries(overrides)) {
    arr[Number(k)] = v;
  }
  return arr;
}

describe('Phase 6 metrics math', () => {
  it('returns nulls (never fake zeros) for empty telemetry', () => {
    const empty = aggregateMetricIntervals([]);
    expect(empty.intervalCount).toBe(0);
    expect(empty.requestsPerSecond).toBeNull();
    expect(empty.serverErrorRatePercent).toBeNull();
    expect(empty.averageLatencyMs).toBeNull();
    expect(empty.p95LatencyMs).toBeNull();
    expect(empty.avgCpuPercent).toBeNull();
    expect(empty.avgMemoryRssBytes).toBeNull();
  });

  it('computes weighted average latency and merges histograms across instances without averaging percentiles', () => {
    // Instance A: 90 fast requests (10-25ms), sum 1800ms
    const instA = {
      intervalSeconds: 10,
      totalRequests: 90,
      successfulRequests: 90,
      failedRequests: 0,
      status1xx: 0,
      status2xx: 90,
      status3xx: 0,
      status4xx: 0,
      status5xx: 0,
      durationSumMs: 1800,
      durationCount: 90,
      durationMinMs: 12,
      durationMaxMs: 24,
      histogramBoundsMs: [...DEFAULT_LATENCY_BOUNDS_MS],
      histogramCounts: makeCounts({ 2: 90 }), // <=25ms
      cpuPercent: 12.5,
      memoryRssBytes: 100_000_000n,
      memoryHeapUsedBytes: 50_000_000n,
      memoryHeapTotalBytes: 70_000_000n,
      processUptimeSeconds: 120,
    };

    // Instance B: 10 slow 5xx requests (500-1000ms), sum 8000ms, missing CPU/memory
    const instB = {
      intervalSeconds: 10,
      totalRequests: 10,
      successfulRequests: 0,
      failedRequests: 10,
      status1xx: 0,
      status2xx: 0,
      status3xx: 0,
      status4xx: 2,
      status5xx: 8,
      durationSumMs: 8000,
      durationCount: 10,
      durationMinMs: 550,
      durationMaxMs: 950,
      histogramBoundsMs: [...DEFAULT_LATENCY_BOUNDS_MS],
      histogramCounts: makeCounts({ 7: 10 }), // <=1000ms
      cpuPercent: null,
      memoryRssBytes: null,
      memoryHeapUsedBytes: null,
      memoryHeapTotalBytes: null,
      processUptimeSeconds: null,
    };

    const agg = aggregateMetricIntervals([instA, instB]);
    expect(agg.totalRequests).toBe(100);
    // Weighted average: (1800 + 8000) / 100 = 98ms (NOT mean of 20ms & 800ms!)
    expect(agg.averageLatencyMs).toBe(98);
    expect(agg.serverErrorRatePercent).toBe(8);
    expect(agg.clientErrorRatePercent).toBe(2);
    expect(agg.minLatencyMs).toBe(12);
    expect(agg.maxLatencyMs).toBe(950);
    expect(agg.requestsPerSecond).toBe(5); // 100 req / 20 observed sec
    expect(agg.p50LatencyMs).not.toBeNull();
    expect(agg.p95LatencyMs).toBeGreaterThan(500);
    expect(agg.p99LatencyMs).toBeGreaterThan(agg.p95LatencyMs!);
    // Null gauges ignored instead of dragging down averages
    expect(agg.avgCpuPercent).toBe(12.5);
    expect(agg.avgMemoryRssBytes).toBe(100_000_000);
  });

  it('handles zero-traffic intervals and +Inf overflow bucket conservatively', () => {
    const zero = aggregateMetricIntervals([
      {
        intervalSeconds: 10,
        totalRequests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        status1xx: 0,
        status2xx: 0,
        status3xx: 0,
        status4xx: 0,
        status5xx: 0,
        durationSumMs: 0,
        durationCount: 0,
        durationMinMs: null,
        durationMaxMs: null,
        histogramBoundsMs: [...DEFAULT_LATENCY_BOUNDS_MS],
        histogramCounts: makeCounts({}),
        cpuPercent: 1.2,
        memoryRssBytes: 80_000_000n,
        memoryHeapUsedBytes: 40_000_000n,
        memoryHeapTotalBytes: 60_000_000n,
        processUptimeSeconds: 10,
      },
    ]);
    expect(zero.requestsPerSecond).toBe(0);
    expect(zero.serverErrorRatePercent).toBeNull();
    expect(zero.averageLatencyMs).toBeNull();
    expect(zero.p95LatencyMs).toBeNull();
    expect(zero.avgCpuPercent).toBe(1.2);

    const overflow = computeHistogramQuantile(
      DEFAULT_LATENCY_BOUNDS_MS,
      makeCounts({ [DEFAULT_LATENCY_BOUNDS_MS.length]: 5 }),
      0.95,
    );
    expect(overflow).toBe(10_000);
  });
});
