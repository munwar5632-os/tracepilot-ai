/**
 * Lightweight Node.js / Express metrics reporter for TracePilot AI.
 *
 * Usage:
 *   import { createMetricsReporter } from './metrics-reporter.mjs';
 *   const reporter = createMetricsReporter({
 *     apiUrl: process.env.TRACEPILOT_API_URL || 'http://127.0.0.1:4100',
 *     ingestKey: process.env.TRACEPILOT_METRICS_KEY,
 *     flushIntervalMs: 10_000,
 *   });
 *   app.use(reporter.middleware);
 *   // On shutdown:
 *   await reporter.close();
 */

import crypto from 'node:crypto';
import os from 'node:os';

export const DEFAULT_LATENCY_BOUNDS_MS = Object.freeze([
  5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000,
]);

function bucketIndex(ms) {
  for (let i = 0; i < DEFAULT_LATENCY_BOUNDS_MS.length; i++) {
    if (ms <= DEFAULT_LATENCY_BOUNDS_MS[i]) return i;
  }
  return DEFAULT_LATENCY_BOUNDS_MS.length; // +Inf overflow bucket
}

function emptyBucketState(startMs) {
  return {
    eventId: `met-${crypto.randomUUID()}`,
    startMs,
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
    histogramCounts: new Array(DEFAULT_LATENCY_BOUNDS_MS.length + 1).fill(0),
  };
}

export function createMetricsReporter(options) {
  const apiUrl = (options.apiUrl || 'http://127.0.0.1:4100').replace(/\/+$/, '');
  const ingestKey = options.ingestKey || '';
  const flushIntervalMs = Math.max(1000, options.flushIntervalMs ?? 10_000);
  const maxBuffered = Math.max(1, options.maxBufferedIntervals ?? 20);
  const instanceId =
    options.instanceId ||
    `${os.hostname().replace(/[^A-Za-z0-9._-]/g, '')}-${process.pid}-${crypto.randomBytes(2).toString('hex')}`;
  const coreCount = Math.max(1, os.cpus().length);

  let current = emptyBucketState(Date.now());
  let lastCpu = process.cpuUsage();
  let lastWallMs = Date.now();
  const retryQueue = [];
  let flushing = false;
  let closed = false;

  function recordRequest(statusCode, durationMs) {
    current.totalRequests += 1;
    if (statusCode >= 500 || statusCode === 0) {
      current.failedRequests += 1;
      current.status5xx += 1;
    } else if (statusCode >= 400) {
      current.failedRequests += 1;
      current.status4xx += 1;
    } else if (statusCode >= 300) {
      current.successfulRequests += 1;
      current.status3xx += 1;
    } else if (statusCode >= 200) {
      current.successfulRequests += 1;
      current.status2xx += 1;
    } else {
      current.successfulRequests += 1;
      current.status1xx += 1;
    }

    if (Number.isFinite(durationMs) && durationMs >= 0) {
      current.durationSumMs += durationMs;
      current.durationCount += 1;
      current.durationMinMs =
        current.durationMinMs === null ? durationMs : Math.min(current.durationMinMs, durationMs);
      current.durationMaxMs =
        current.durationMaxMs === null ? durationMs : Math.max(current.durationMaxMs, durationMs);
      current.histogramCounts[bucketIndex(durationMs)] += 1;
    }
  }

  function middleware(_req, res, next) {
    const startNs = process.hrtime.bigint();
    let recorded = false;
    const finishOnce = (aborted) => {
      if (recorded) return;
      recorded = true;
      const durMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      const status = aborted && !res.headersSent ? 499 : res.statusCode;
      recordRequest(status, durMs);
    };
    res.once('finish', () => finishOnce(false));
    res.once('close', () => finishOnce(!res.writableEnded));
    next();
  }

  function snapshotInterval() {
    const endMs = Date.now();
    const cpuDelta = process.cpuUsage(lastCpu);
    lastCpu = process.cpuUsage();
    const elapsedWallMs = Math.max(1, endMs - lastWallMs);
    lastWallMs = endMs;

    // Single-core equivalent CPU percentage: 100% = 1 full CPU core.
    const totalCpuUs = cpuDelta.user + cpuDelta.system;
    const cpuPercent = Math.round((totalCpuUs / (elapsedWallMs * 1000)) * 10000) / 100;
    const mem = process.memoryUsage();

    const prev = current;
    current = emptyBucketState(endMs);
    const safeStartMs = prev.startMs >= endMs ? endMs - 1000 : prev.startMs;

    return {
      eventId: prev.eventId,
      instanceId,
      intervalStart: new Date(safeStartMs).toISOString(),
      intervalEnd: new Date(endMs).toISOString(),
      totalRequests: prev.totalRequests,
      successfulRequests: prev.successfulRequests,
      failedRequests: prev.failedRequests,
      status1xx: prev.status1xx,
      status2xx: prev.status2xx,
      status3xx: prev.status3xx,
      status4xx: prev.status4xx,
      status5xx: prev.status5xx,
      durationSumMs: Math.round(prev.durationSumMs * 100) / 100,
      durationCount: prev.durationCount,
      durationMinMs:
        prev.durationMinMs === null ? null : Math.round(prev.durationMinMs * 100) / 100,
      durationMaxMs:
        prev.durationMaxMs === null ? null : Math.round(prev.durationMaxMs * 100) / 100,
      histogramBoundsMs: [...DEFAULT_LATENCY_BOUNDS_MS],
      histogramCounts: prev.histogramCounts,
      cpuPercent,
      cpuCoreCount: coreCount,
      memoryRssBytes: mem.rss,
      memoryHeapUsedBytes: mem.heapUsed,
      memoryHeapTotalBytes: mem.heapTotal,
      processUptimeSeconds: Math.floor(process.uptime()),
    };
  }

  async function flush() {
    if (flushing || !ingestKey) return { skipped: true };
    flushing = true;
    try {
      const interval = snapshotInterval();
      retryQueue.push(interval);
      while (retryQueue.length > maxBuffered) retryQueue.shift();

      const batch = [...retryQueue];
      const res = await fetch(`${apiUrl}/api/v1/ingest/metrics`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TracePilot-Key': ingestKey,
        },
        body: JSON.stringify({ intervals: batch }),
      });

      if (res.ok) {
        retryQueue.length = 0;
        return { flushed: batch.length, status: res.status };
      }
      return { flushed: 0, status: res.status };
    } catch {
      // Never crash or block the monitored application on reporting failure.
      return { flushed: 0, error: true };
    } finally {
      flushing = false;
    }
  }

  const timer = ingestKey ? setInterval(() => void flush(), flushIntervalMs) : null;
  if (timer && typeof timer.unref === 'function') timer.unref();

  return {
    instanceId,
    middleware,
    recordRequest,
    flush,
    async close() {
      if (closed) return;
      closed = true;
      if (timer) clearInterval(timer);
      await flush().catch(() => {});
    },
  };
}
