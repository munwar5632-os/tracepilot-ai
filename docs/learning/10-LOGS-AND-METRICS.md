# 10 — Structured Logs & Application Metrics

## What It Is

Beyond synthetic health probes, monitored applications **push** telemetry directly to TracePilot AI over two authenticated ingestion endpoints:
- `POST /api/v1/ingest/logs` (requires `logs:write` scope)
- `POST /api/v1/ingest/metrics` (requires `metrics:write` scope)

---

## Why Both Logs and Metrics?

- **Metrics** tell you *what* changed and *how much* (throughput, error rate, p50/p95/p99 latency, CPU %, RSS/heap memory).
- **Logs** tell you *why* it happened (`DatabaseTimeoutError`, `requestId`, `traceId`, route, status code, stack trace).

---

## Lifecycle #4 — Sending a Structured Log

```mermaid
sequenceDiagram
  participant App as External Express App
  participant API as POST /api/v1/ingest/logs
  participant Auth as IngestionKey Middleware
  participant Red as Secret Redactor
  participant DB as PostgreSQL (log_entries)
  participant Pub as Redis Pub/Sub -> Socket.IO

  App->>API: Header X-TracePilot-Key + JSON { events: [...] }
  API->>Auth: SHA-256 lookup key hash, verify active & scope logs:write
  Auth-->>API: Trusted { workspaceId, projectId, environmentId, serviceId }
  API->>Red: Redact Authorization, Cookie, JWTs, passwords, API keys
  API->>DB: INSERT ON CONFLICT (service_id, event_id) DO NOTHING (dedupe)
  API->>Pub: Publish redacted log event to authorized room
  API-->>App: 202 Accepted { accepted, duplicates }
```

---

## Actual Code Excerpt: Latency Histogram Metrics Reporter

From [examples/demo-service/metrics-reporter.mjs](file:///D:/TracePilot%20AI/examples/demo-service/metrics-reporter.mjs#L19-L28):

```js
export const DEFAULT_LATENCY_BOUNDS_MS = Object.freeze([
  5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000,
]);

function bucketIndex(ms) {
  for (let i = 0; i < DEFAULT_LATENCY_BOUNDS_MS.length; i++) {
    if (ms <= DEFAULT_LATENCY_BOUNDS_MS[i]) return i;
  }
  return DEFAULT_LATENCY_BOUNDS_MS.length; // +Inf overflow bucket
}
```

**Explanation:** Instead of sending 10,000 raw latency floats per second (expensive bandwidth & storage), the reporter aggregates requests into **12 fixed histogram buckets** per 10-second interval. That lets PostgreSQL merge intervals across multiple instances accurately and compute p50/p95/p99 percentiles without storing raw per-request rows.

---

## Connecting an External Express App (Safe PowerShell Example)

```powershell
# Prompt securely so the secret never hits shell history
$secret = Read-Host "Paste TracePilot ingestion key" -AsSecureString
$env:TRACEPILOT_INGEST_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
)
$env:TRACEPILOT_API_URL = "http://127.0.0.1:4100"

# Run the built-in log producer or metrics workload demo
node examples/demo-service/log-producer.mjs errors
node examples/demo-service/workload-demo.mjs mixed

# Clear when done
Remove-Item Env:TRACEPILOT_INGEST_KEY
```

---

## Verified Acceptance Behavior

- `INFO`, `WARN`, `ERROR`, `FATAL` events accepted (`202 Accepted`).
- Duplicate `eventId` entries deduplicated automatically (`duplicates: 1`).
- Sensitive fields (`Authorization: Bearer ...`, `password`, JWTs) redacted before persistence and broadcast.
- Wrong credential scope (`metrics:write` key posting to `/ingest/logs`) rejected with `403`.

---

## Common Mistakes

1. **Awaiting log/metric HTTP flushes inside every Express request handler:** Always buffer & flush asynchronously with `timer.unref()` so monitoring never crashes or slows your app (see `metrics-reporter.mjs:184-185`).
2. **Using raw averages instead of percentiles:** A `120ms` average can hide a terrible `3200ms` p95 caused by DB timeouts.
3. **Logging secrets (`Authorization`, `Cookie`, `password`):** Always redact before writing to DB or sending to an LLM.

---

## Practical Exercises

1. Run `npm run test:logs` and `npm run test:metrics` and watch real PostgreSQL + Redis assertions pass.
2. Read `examples/demo-service/metrics-reporter.mjs` lines 95-110 to see how `res.once('finish')` and `res.once('close')` avoid double-counting aborted requests.
3. Create a disposable credential in the UI, run `node examples/demo-service/log-producer.mjs warnings`, and filter by `WARN` in Live Logs.

---

## Interview Questions & Answers

- **Beginner:** *Why return `202 Accepted` for telemetry ingestion?*  
  **Answer:** It confirms the batch was validated and accepted for storage/fan-out without implying synchronous downstream incident processing is finished.
- **Intermediate:** *How do you compute p95 latency across 3 server instances accurately?*  
  **Answer:** You **cannot** average each instance's p95! Sum their **histogram bucket counts** for the time window, then interpolate the 95th percentile from the merged cumulative distribution.
- **Advanced:** *Why require client-generated `eventId` on ingested logs and metric intervals?*  
  **Answer:** Network retries are inevitable; idempotency keys (`ON CONFLICT DO NOTHING`) guarantee retrying a timed-out batch never double-counts errors or inflates request totals.
