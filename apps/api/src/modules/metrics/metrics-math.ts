/**
 * Canonical fixed latency histogram upper bounds (milliseconds).
 * Every reporter submits `bounds.length + 1` counts; the last slot is the `+Inf` overflow bucket.
 */
export const DEFAULT_LATENCY_BOUNDS_MS: readonly number[] = Object.freeze([
  5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000,
]);

export interface MetricIntervalLike {
  intervalStart?: Date | string;
  intervalEnd?: Date | string;
  intervalSeconds: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  status1xx: number;
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  durationSumMs: number;
  durationCount: number;
  durationMinMs: number | null;
  durationMaxMs: number | null;
  histogramBoundsMs: number[];
  histogramCounts: number[];
  cpuPercent: number | null;
  memoryRssBytes: bigint | number | null;
  memoryHeapUsedBytes: bigint | number | null;
  memoryHeapTotalBytes: bigint | number | null;
  processUptimeSeconds: number | null;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function isCompatibleHistogramBounds(bounds: number[]): boolean {
  if (bounds.length !== DEFAULT_LATENCY_BOUNDS_MS.length) return false;
  for (let i = 0; i < bounds.length; i++) {
    if (bounds[i] !== DEFAULT_LATENCY_BOUNDS_MS[i]) return false;
  }
  return true;
}

export interface QuantileEstimate {
  value: number | null;
  overflow: boolean;
}

/**
 * Same linear interpolation as `computeHistogramQuantile`, but explicitly flags
 * when the quantile lands in the `+Inf` overflow bucket so callers can display
 * `>10000 ms` instead of presenting the lower edge as an exact measurement.
 */
export function computeHistogramQuantileWithOverflow(
  bounds: readonly number[],
  counts: readonly number[],
  q: number,
): QuantileEstimate {
  if (counts.length !== bounds.length + 1) return { value: null, overflow: false };
  const total = counts.reduce((acc, c) => acc + c, 0);
  if (total <= 0) return { value: null, overflow: false };
  const rank = Math.max(0, Math.min(1, q)) * total;
  let cumulative = 0;
  let prevBound = 0;

  for (let i = 0; i < counts.length; i++) {
    const bucketCount = counts[i] ?? 0;
    cumulative += bucketCount;
    if (cumulative >= rank) {
      if (i >= bounds.length) {
        return { value: bounds[bounds.length - 1] ?? 0, overflow: true };
      }
      const upper = bounds[i] ?? prevBound;
      const inBucketBefore = cumulative - bucketCount;
      if (bucketCount <= 0) return { value: round2(upper), overflow: false };
      const fraction = (rank - inBucketBefore) / bucketCount;
      return { value: round2(prevBound + (upper - prevBound) * fraction), overflow: false };
    }
    prevBound = bounds[i] ?? prevBound;
  }

  return { value: round2(bounds[bounds.length - 1] ?? 0), overflow: false };
}

/**
 * Computes the merged wall-clock union duration (seconds) across intervals so
 * overlapping multi-instance reporting intervals are never double-counted.
 */
export function computeMergedObservedWallSeconds(
  intervals: readonly MetricIntervalLike[],
): number | null {
  const ranges: Array<[number, number]> = [];
  for (const row of intervals) {
    if (!row.intervalStart || !row.intervalEnd) return null;
    const s = new Date(row.intervalStart).getTime();
    const e = new Date(row.intervalEnd).getTime();
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return null;
    ranges.push([s, e]);
  }
  if (ranges.length === 0) return 0;
  ranges.sort((a, b) => a[0] - b[0]);
  let totalMs = 0;
  let [curStart, curEnd] = ranges[0]!;
  for (let i = 1; i < ranges.length; i++) {
    const [s, e] = ranges[i]!;
    if (s <= curEnd) {
      if (e > curEnd) curEnd = e;
    } else {
      totalMs += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  totalMs += curEnd - curStart;
  return round2(totalMs / 1000);
}

/**
 * Estimates percentile `q` (0..1) from mergeable histogram bucket counts via linear interpolation
 * within the target bucket (Prometheus-style histogram_quantile approximation).
 *
 * Returns `null` when total count is 0.
 * If the quantile falls inside the `+Inf` overflow bucket, returns the highest finite bound.
 */
export function computeHistogramQuantile(
  bounds: readonly number[],
  counts: readonly number[],
  q: number,
): number | null {
  return computeHistogramQuantileWithOverflow(bounds, counts, q).value;
}

export interface AggregatedMetricsSummary {
  intervalCount: number;
  observedSeconds: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  status1xx: number;
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  requestsPerSecond: number | null;
  serverErrorRatePercent: number | null;
  clientErrorRatePercent: number | null;
  averageLatencyMs: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  p99LatencyMs: number | null;
  p50Overflow: boolean;
  p95Overflow: boolean;
  p99Overflow: boolean;
  observedWallSeconds: number | null;
  avgCpuPercent: number | null;
  avgMemoryRssBytes: number | null;
  avgMemoryHeapUsedBytes: number | null;
  avgMemoryHeapTotalBytes: number | null;
  histogramCounts: number[];
}

/**
 * Merges multiple reporting intervals cleanly:
 * - Sums compatible counters and histogram buckets (NEVER averages precomputed percentiles!).
 * - Computes weighted average latency from durationSumMs / durationCount.
 * - Averages gauges strictly across intervals that actually reported them (ignores nulls).
 * - Never fabricates missing telemetry as 0.
 */
export function aggregateMetricIntervals(
  intervals: readonly MetricIntervalLike[],
  overrideWindowSeconds?: number,
): AggregatedMetricsSummary {
  const histLen = DEFAULT_LATENCY_BOUNDS_MS.length + 1;
  const histogramCounts = new Array<number>(histLen).fill(0);

  if (intervals.length === 0) {
    return {
      intervalCount: 0,
      observedSeconds: 0,
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      status1xx: 0,
      status2xx: 0,
      status3xx: 0,
      status4xx: 0,
      status5xx: 0,
      requestsPerSecond: null,
      serverErrorRatePercent: null,
      clientErrorRatePercent: null,
      averageLatencyMs: null,
      minLatencyMs: null,
      maxLatencyMs: null,
      p50LatencyMs: null,
      p95LatencyMs: null,
      p99LatencyMs: null,
      p50Overflow: false,
      p95Overflow: false,
      p99Overflow: false,
      observedWallSeconds: 0,
      avgCpuPercent: null,
      avgMemoryRssBytes: null,
      avgMemoryHeapUsedBytes: null,
      avgMemoryHeapTotalBytes: null,
      histogramCounts,
    };
  }

  let totalRequests = 0;
  let successfulRequests = 0;
  let failedRequests = 0;
  let status1xx = 0;
  let status2xx = 0;
  let status3xx = 0;
  let status4xx = 0;
  let status5xx = 0;
  let durationSumMs = 0;
  let durationCount = 0;
  let minLatencyMs: number | null = null;
  let maxLatencyMs: number | null = null;
  let observedSeconds = 0;

  let cpuSum = 0;
  let cpuCount = 0;
  let rssSum = 0;
  let rssCount = 0;
  let heapUsedSum = 0;
  let heapUsedCount = 0;
  let heapTotalSum = 0;
  let heapTotalCount = 0;

  for (const row of intervals) {
    observedSeconds += row.intervalSeconds;
    totalRequests += row.totalRequests;
    successfulRequests += row.successfulRequests;
    failedRequests += row.failedRequests;
    status1xx += row.status1xx;
    status2xx += row.status2xx;
    status3xx += row.status3xx;
    status4xx += row.status4xx;
    status5xx += row.status5xx;
    durationSumMs += row.durationSumMs;
    durationCount += row.durationCount;

    if (row.durationMinMs !== null) {
      minLatencyMs =
        minLatencyMs === null ? row.durationMinMs : Math.min(minLatencyMs, row.durationMinMs);
    }
    if (row.durationMaxMs !== null) {
      maxLatencyMs =
        maxLatencyMs === null ? row.durationMaxMs : Math.max(maxLatencyMs, row.durationMaxMs);
    }

    if (
      isCompatibleHistogramBounds(row.histogramBoundsMs) &&
      row.histogramCounts.length === histLen
    ) {
      for (let i = 0; i < histLen; i++) {
        histogramCounts[i] = (histogramCounts[i] ?? 0) + (row.histogramCounts[i] ?? 0);
      }
    }

    if (row.cpuPercent !== null && Number.isFinite(row.cpuPercent)) {
      cpuSum += row.cpuPercent;
      cpuCount += 1;
    }
    if (row.memoryRssBytes !== null) {
      rssSum += Number(row.memoryRssBytes);
      rssCount += 1;
    }
    if (row.memoryHeapUsedBytes !== null) {
      heapUsedSum += Number(row.memoryHeapUsedBytes);
      heapUsedCount += 1;
    }
    if (row.memoryHeapTotalBytes !== null) {
      heapTotalSum += Number(row.memoryHeapTotalBytes);
      heapTotalCount += 1;
    }
  }

  const mergedWall = computeMergedObservedWallSeconds(intervals);
  const effectiveObservedSeconds = mergedWall !== null ? mergedWall : observedSeconds;
  const denomSeconds =
    overrideWindowSeconds && overrideWindowSeconds > 0
      ? overrideWindowSeconds
      : effectiveObservedSeconds;
  const p50 = computeHistogramQuantileWithOverflow(DEFAULT_LATENCY_BOUNDS_MS, histogramCounts, 0.5);
  const p95 = computeHistogramQuantileWithOverflow(
    DEFAULT_LATENCY_BOUNDS_MS,
    histogramCounts,
    0.95,
  );
  const p99 = computeHistogramQuantileWithOverflow(
    DEFAULT_LATENCY_BOUNDS_MS,
    histogramCounts,
    0.99,
  );

  return {
    intervalCount: intervals.length,
    observedSeconds: round2(effectiveObservedSeconds),
    observedWallSeconds: mergedWall,
    totalRequests,
    successfulRequests,
    failedRequests,
    status1xx,
    status2xx,
    status3xx,
    status4xx,
    status5xx,
    requestsPerSecond: denomSeconds > 0 ? round2(totalRequests / denomSeconds) : null,
    serverErrorRatePercent: totalRequests > 0 ? round2((status5xx / totalRequests) * 100) : null,
    clientErrorRatePercent: totalRequests > 0 ? round2((status4xx / totalRequests) * 100) : null,
    averageLatencyMs: durationCount > 0 ? round2(durationSumMs / durationCount) : null,
    minLatencyMs: minLatencyMs === null ? null : round2(minLatencyMs),
    maxLatencyMs: maxLatencyMs === null ? null : round2(maxLatencyMs),
    p50LatencyMs: p50.value,
    p95LatencyMs: p95.value,
    p99LatencyMs: p99.value,
    p50Overflow: p50.overflow,
    p95Overflow: p95.overflow,
    p99Overflow: p99.overflow,
    avgCpuPercent: cpuCount > 0 ? round2(cpuSum / cpuCount) : null,
    avgMemoryRssBytes: rssCount > 0 ? Math.round(rssSum / rssCount) : null,
    avgMemoryHeapUsedBytes: heapUsedCount > 0 ? Math.round(heapUsedSum / heapUsedCount) : null,
    avgMemoryHeapTotalBytes: heapTotalCount > 0 ? Math.round(heapTotalSum / heapTotalCount) : null,
    histogramCounts,
  };
}
