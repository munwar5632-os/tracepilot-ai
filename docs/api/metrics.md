# Application Metrics & Analytics API (Phase 6)

## How a Single HTTP Request Becomes a Dashboard Metric

1. An incoming HTTP request hits an Express service instrumented with `createMetricsReporter()` ([metrics-reporter.mjs](../../examples/demo-service/metrics-reporter.mjs)).
2. The middleware records a monotonic start time via `process.hrtime.bigint()`.
3. When the response emits `finish` (or `close` if aborted), the reporter computes the elapsed duration in milliseconds and records the request **at most once** into in-memory counters (`totalRequests`, `successfulRequests`, `failedRequests`, `status1xx`–`status5xx`), `durationSumMs`/`durationCount`/`min`/`max`, and a canonical fixed-bound latency histogram.
4. Every flush interval (default `10s`), the reporter snapshots the interval along with real `process.cpuUsage()` deltas (single-core equivalent %) and `process.memoryUsage()` (`rss`, `heapUsed`, `heapTotal`), assigns a unique `eventId`, and sends `POST /api/v1/ingest/metrics` using `X-TracePilot-Key`.
5. The API validates credential scope (`metrics:write`), verifies counter/status/histogram consistency via Zod, and persists the interval idempotently into `service_metric_intervals` (`ON CONFLICT (service_id, event_id) DO NOTHING`).
6. After PostgreSQL commit, the API publishes a lightweight `metric.interval.ingested` event to Redis Pub/Sub (`tracepilot:metrics:events`), which Socket.IO forwards only to authorized rooms (`METRIC_READ`).
7. The desktop Metrics dashboard (`MetricsDashboardPage`) receives the notification, invalidates TanStack Query with debouncing, and displays aggregated KPIs, mergeable histogram percentiles (`P50`/`P95`/`P99`), status distributions, and CPU/memory trends.

## Credential Scopes

`service_ingestion_credentials.scopes` (`TEXT[]`, default `['logs:write']`):
- `logs:write` — required for `POST /api/v1/ingest/logs`
- `metrics:write` — required for `POST /api/v1/ingest/metrics`

Existing log credentials retain `['logs:write']` only and receive `403 FORBIDDEN` on `/ingest/metrics`.

## Permission

- `METRIC_READ` — granted to `ADMIN`, `DEVELOPER`, and `VIEWER`.

## Endpoints

### Machine Ingestion
- `POST /api/v1/ingest/metrics` (`X-TracePilot-Key` with `metrics:write` scope)
  - Accepts a single interval or `{ "intervals": [...] }` batch.
  - Canonical histogram bounds (ms): `[5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000]` + `+Inf` overflow bucket.
  - Returns `202`: `{ success: true, data: { accepted, duplicates, total } }`.

### Query Endpoints (Dashboard Auth + `METRIC_READ`)
- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/metrics/overview?range=15m&serviceId=&instanceId=`
- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/services/:serviceId/metrics?range=15m&instanceId=`

Time ranges & bucket sizes: `5m` (`10s`), `15m` (`30s`), `1h` (`60s`), `6h` (`300s`), `24h` (`900s`), `7d` (`3600s`), `custom`.

## Calculation Semantics & Limitations

- **RPS:** `totalRequests / observedSeconds` (or bucket duration for time-series).
- **Server error rate:** `(status5xx / totalRequests) * 100` (`null` when `totalRequests === 0`). `4xx` client errors are tracked separately.
- **Weighted average latency:** `sum(durationSumMs) / sum(durationCount)`.
- **P50 / P95 / P99:** Computed by merging histogram bucket counts and linearly interpolating within the target bucket (Prometheus-style `histogram_quantile`). Precomputed percentiles are **never** averaged across intervals or instances. Quantiles falling in the `+Inf` overflow bucket return `10000 ms` conservatively.
- **CPU %:** Single-core equivalent (`100% = 1 full CPU core`).
- **Missing telemetry:** Empty buckets return `null` (`connectNulls={false}` in Recharts) and never display as fake zeros.
- **Retention:** Hourly BullMQ retention scheduler deletes expired `service_metric_intervals` rows in bounded batches (`METRIC_RETENTION_DAYS=7`, `LOG_CLEANUP_BATCH_SIZE=500`).

## Local Demo Commands (PowerShell)

```powershell
$env:TRACEPILOT_METRICS_KEY = "tpk_<your-key-id>_<your-secret>"
node examples/demo-service/workload-demo.mjs mixed
node examples/demo-service/workload-demo.mjs errors
node examples/demo-service/workload-demo.mjs slow
node examples/demo-service/workload-demo.mjs recovery
```
