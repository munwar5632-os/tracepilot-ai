import type { Request, Response, NextFunction } from 'express';

/**
 * Lightweight, zero-dependency Prometheus metrics collector.
 * Strictly avoids high-cardinality labels (user IDs, raw paths, tokens, UUIDs).
 */
const httpRequestsTotal = new Map<string, number>();
const httpDurationBucketsMs = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const httpDurationCounts = new Array<number>(httpDurationBucketsMs.length + 1).fill(0);
let httpDurationSumMs = 0;
let httpDurationTotal = 0;
let processStartedAtSeconds = Math.floor(Date.now() / 1000);

function normalizeRouteGroup(path: string): string {
  if (path.startsWith('/api/v1/internal/mcp/tools/')) return '/api/v1/internal/mcp/tools/:tool';
  if (path.startsWith('/api/v1/auth')) return '/api/v1/auth';
  if (path.startsWith('/api/v1/notifications')) return '/api/v1/notifications';
  if (path.startsWith('/api/v1/ingest')) return '/api/v1/ingest';
  if (path.startsWith('/api/v1/workspaces')) return '/api/v1/workspaces';
  if (path === '/healthz' || path === '/readyz' || path === '/metrics') return path;
  return 'other';
}

export function prometheusMetricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.path === '/metrics') {
    next();
    return;
  }
  const start = performance.now();
  res.on('finish', () => {
    const durationMs = Math.max(0, performance.now() - start);
    const route = normalizeRouteGroup(req.path);
    const statusClass = `${Math.floor(res.statusCode / 100)}xx`;
    const key = `${req.method}|${route}|${statusClass}`;
    httpRequestsTotal.set(key, (httpRequestsTotal.get(key) ?? 0) + 1);

    httpDurationSumMs += durationMs;
    httpDurationTotal += 1;
    let bucketed = false;
    for (let i = 0; i < httpDurationBucketsMs.length; i++) {
      if (durationMs <= (httpDurationBucketsMs[i] ?? 0)) {
        httpDurationCounts[i] = (httpDurationCounts[i] ?? 0) + 1;
        bucketed = true;
        break;
      }
    }
    if (!bucketed) {
      httpDurationCounts[httpDurationBucketsMs.length] =
        (httpDurationCounts[httpDurationBucketsMs.length] ?? 0) + 1;
    }
  });
  next();
}

export function renderPrometheusMetrics(): string {
  const mem = process.memoryUsage();
  const lines: string[] = [
    '# HELP tracepilot_process_start_time_seconds Start time of the API process since unix epoch.',
    '# TYPE tracepilot_process_start_time_seconds gauge',
    `tracepilot_process_start_time_seconds ${processStartedAtSeconds}`,
    '# HELP tracepilot_process_resident_memory_bytes Resident memory size in bytes.',
    '# TYPE tracepilot_process_resident_memory_bytes gauge',
    `tracepilot_process_resident_memory_bytes ${mem.rss}`,
    '# HELP tracepilot_process_heap_used_bytes Heap used in bytes.',
    '# TYPE tracepilot_process_heap_used_bytes gauge',
    `tracepilot_process_heap_used_bytes ${mem.heapUsed}`,
    '# HELP tracepilot_http_requests_total Total HTTP requests grouped by method, route, and status class.',
    '# TYPE tracepilot_http_requests_total counter',
  ];

  for (const [key, count] of httpRequestsTotal.entries()) {
    const [method, route, statusClass] = key.split('|');
    lines.push(
      `tracepilot_http_requests_total{method="${method}",route="${route}",status_class="${statusClass}"} ${count}`,
    );
  }

  lines.push(
    '# HELP tracepilot_http_request_duration_ms HTTP request duration histogram in milliseconds.',
    '# TYPE tracepilot_http_request_duration_ms histogram',
  );
  let cumulative = 0;
  for (let i = 0; i < httpDurationBucketsMs.length; i++) {
    cumulative += httpDurationCounts[i] ?? 0;
    lines.push(
      `tracepilot_http_request_duration_ms_bucket{le="${httpDurationBucketsMs[i]}"} ${cumulative}`,
    );
  }
  cumulative += httpDurationCounts[httpDurationBucketsMs.length] ?? 0;
  lines.push(`tracepilot_http_request_duration_ms_bucket{le="+Inf"} ${cumulative}`);
  lines.push(`tracepilot_http_request_duration_ms_sum ${httpDurationSumMs.toFixed(2)}`);
  lines.push(`tracepilot_http_request_duration_ms_count ${httpDurationTotal}`);

  return `${lines.join('\n')}\n`;
}

export function resetPrometheusMetricsForTest(): void {
  httpRequestsTotal.clear();
  httpDurationCounts.fill(0);
  httpDurationSumMs = 0;
  httpDurationTotal = 0;
  processStartedAtSeconds = Math.floor(Date.now() / 1000);
}
