# Monitoring, Ingestion & Incident Flow

This document specifies how TracePilot AI collects service health signals, structured logs, and metrics, detects and deduplicates incidents, emits real-time updates, and executes recovery detection.

---

## 1. End-to-End Monitoring Pipeline

```mermaid
flowchart LR
    subgraph Sources["Telemetry Sources"]
        Target["Monitored Service"]
        Demo["examples/demo-service"]
    end

    subgraph WorkerProc["apps/worker (BullMQ)"]
        Scheduler["Repeatable Probe Scheduler"]
        SSRF["SSRF Guard & DNS Validator"]
        Prober["HTTP Health Prober"]
        Evaluator["Incident State Evaluator"]
        Retention["Retention Cleanup Job"]
        Notifier["Notification Dispatcher"]
    end

    subgraph APIProc["apps/api"]
        Ingest["/api/v1/ingest/* (API Key Auth)"]
        Redactor["Secret Redaction Pipeline"]
        WS["Socket.IO Broadcast Gateway"]
    end

    subgraph Store["Storage & Messaging"]
        PG[("PostgreSQL")]
        Redis[("Redis Pub/Sub & BullMQ")]
    end

    Scheduler --> SSRF --> Prober
    Prober -->|"GET /health"| Target
    Prober -->|"GET /health"| Demo
    Prober -->|"Insert HealthCheckResult"| PG
    Prober -->|"Enqueue evaluate-health"| Redis

    Target -->|"Logs & Metrics"| Ingest
    Demo -->|"Logs & Metrics"| Ingest
    Ingest --> Redactor -->|"Batch Insert"| PG
    Redactor -->|"Publish logs:new"| Redis

    Redis --> Evaluator
    Evaluator -->|"Transaction: Open/Update/Resolve Incident"| PG
    Evaluator -->|"Publish incident:updated"| Redis
    Evaluator -->|"Enqueue notify"| Redis
    Evaluator -.->|"Optional: Enqueue auto-investigate"| Redis

    Redis --> Notifier
    Redis --> WS
    Retention -->|"Delete Expired Batches"| PG
```

---

## 2. Health Check Monitoring Flow

### 2.1 Service Registration & Authorization
1. A project `ADMIN` or `DEVELOPER` registers a service with:
   - `name`, `slug`, `environment` (`development`, `staging`, `production`)
   - `healthCheckUrl` (must use `http://` or `https://`)
   - `monitoringIntervalSec` (bounded, e.g., `15` to `3600`, default `30`)
   - `timeoutMs` (bounded, e.g., `500` to `15000`, default `5000`)
   - `expectedStatusCode` (default `200`, or range `200–299`)
   - `failureThreshold` (default `3`), `recoveryThreshold` (default `2`)
   - Explicit ownership/authorization confirmation flag (`isAuthorizedTarget: true`)
2. Registration passes SSRF validation before saving AND again before every probe execution (protects against DNS rebinding).

### 2.2 SSRF Validation Steps (Every Probe)
1. Parse URL with strict `URL` parser; allow only `http:` and `https:`. Reject embedded `username:password@` credentials.
2. Check hostname against explicit deny/allow policy:
   - Resolve A/AAAA records using DNS lookup.
   - Reject loopback (`127.0.0.0/8`, `::1`), unspecified (`0.0.0.0`, `::`), link-local/cloud metadata (`169.254.0.0/16`, `fe80::/10`), multicast, and RFC1918 private ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) **unless** the exact host is listed in `HEALTH_ALLOWED_HOSTS` or `HEALTH_ALLOW_PRIVATE_TARGETS=true` (local dev only).
3. Pin the validated IP for the socket connection (prevents TOCTOU DNS rebinding).
4. Disable automatic redirects (or re-validate every redirect target up to max 2 hops).
5. Stream-limit response body read (e.g., max 64 KB) and abort on `timeoutMs`.

### 2.3 Probe Execution & Metrics Captured
Each probe persists a `HealthCheckResult`:
- `status`: `UP` | `DEGRADED` | `DOWN` | `TIMEOUT` | `ERROR`
- `httpStatusCode` (nullable)
- `responseTimeMs`
- `errorMessage` (sanitized, truncated to 500 chars)
- `checkedAt` (UTC)

Uptime percentage for a window (`24h`, `7d`, `30d`) is computed from persisted probe results:
`uptimePct = (healthyChecks / totalChecks) * 100` (with explicit handling when `totalChecks === 0` returning `null`, never a fake `100%`).

---

## 3. Structured Logs & Metrics Ingestion

### 3.1 Log Ingestion
1. Client sends batch `POST /api/v1/ingest/logs` (max 100 entries/request, max 2 MB body) authenticated by `X-API-Key`.
2. API hashes incoming key with `SERVICE_INGEST_KEY_PEPPER`, looks up active `ServiceApiKey`, verifies service is not archived/paused, and derives `projectId` + `serviceId` server-side (never trusts client-supplied tenant IDs).
3. Zod validates schema: `timestamp`, `level` (`TRACE`/`DEBUG`/`INFO`/`WARN`/`ERROR`/`FATAL`), `message`, optional `correlationId`, `traceId`, `spanId`, `metadata` (JSON).
4. **Secret Redaction Pipeline** scrubs sensitive keys (`password`, `token`, `secret`, `authorization`, `cookie`, `apiKey`, etc.) and common credential regexes (Bearer tokens, JWTs, connection strings) from both `message` and `metadata`.
5. Records are batch-inserted into `LogEntry` inside PostgreSQL and published to Redis channel `project:{projectId}:logs` for live Socket.IO streaming.

### 3.2 Metrics Ingestion
1. Client sends `POST /api/v1/ingest/metrics` with typed metric points:
   - `request_count`, `error_count`, `error_rate`, `latency_ms` (`avg`/`p50`/`p95`/`p99`), `cpu_percent`, `memory_mb`, `memory_percent`, `availability`, or bounded custom metrics.
2. Server validates numeric finiteness (`!NaN`, `!Infinity`), bounds timestamps (reject far-future skew > 5 min), and attaches `projectId` + `serviceId`.
3. Metrics are persisted in `MetricPoint` and optionally aggregated into hourly rollups for fast historical charts.

---

## 4. Incident Detection, Deduplication & Recovery

```mermaid
stateDiagram-v2
    [*] --> Healthy
    Healthy --> Suspect: Probe fails (count < failureThreshold)
    Suspect --> Healthy: Probe succeeds (reset counter)
    Suspect --> OPEN: consecutiveFailures >= failureThreshold
    OPEN --> ACKNOWLEDGED: User acknowledges
    OPEN --> RESOLVED: consecutiveSuccesses >= recoveryThreshold (Auto-Recovery)
    ACKNOWLEDGED --> INVESTIGATING: AI or human investigation started
    OPEN --> INVESTIGATING: AI or human investigation started
    INVESTIGATING --> RESOLVED: Manual resolve OR Auto-Recovery
    ACKNOWLEDGED --> RESOLVED: Manual resolve OR Auto-Recovery
    RESOLVED --> OPEN: Regression after resolved (new incident or reopen policy)
```

### 4.1 Detection Rules
- **Consecutive Health Failure:** `>= failureThreshold` consecutive `DOWN`/`TIMEOUT`/`ERROR` checks opens an incident (`severity`: `CRITICAL` if service is marked critical tier or HTTP 5xx/timeout unreachable; `HIGH` otherwise).
- **Error-Rate Threshold (Configurable Rule):** Error rate exceeds configured threshold (e.g., `> 5%` over a 5-minute window with minimum request volume, e.g., `>= 20` requests) opens/updates an incident (`WARNING` or `HIGH`).
- **Latency Threshold (Configurable Rule):** `p95` latency exceeds threshold across consecutive windows (`WARNING`).

### 4.2 Deduplication (Fingerprint Strategy)
To prevent alert storms during prolonged outages, every incident receives a deterministic `fingerprint`:
```text
fingerprint = sha256(projectId + ":" + serviceId + ":" + ruleType + ":" + conditionKey)
```
- Before creating an incident, the evaluator runs inside a **database transaction** with a row-level lock / unique partial index on `(fingerprint)` where `status IN ('OPEN', 'ACKNOWLEDGED', 'INVESTIGATING')`.
- If an active incident already exists with the same fingerprint:
  - Increment `occurrenceCount`, update `lastSeenAt`.
  - Append a subtle `REPEAT_FAILURE` timeline event (rate-limited so DB isn't flooded).
  - Escalate severity if newly observed condition is worse.
  - Do **NOT** create a duplicate incident or spam notifications.

### 4.3 Automatic Recovery Detection
- When `consecutiveSuccesses >= recoveryThreshold` (default `2`) for the affected service and rule condition clears:
  - Transition active incident to `RESOLVED` with `resolvedAt = now()` and `resolutionType = 'AUTO_RECOVERED'`.
  - Insert `AUTO_RECOVERED` timeline event with recovery duration (`resolvedAt - openedAt`).
  - Publish `incident:resolved` over Redis → Socket.IO and send recovery notification (if user preference allows).

### 4.4 Idempotency Guarantee
- Each scheduled health probe uses a deterministic BullMQ `jobId` bucketed by interval (`health:{serviceId}:{epochBucket}`) so duplicate workers never probe the same service twice in the same interval.
- Incident evaluation keys off the latest committed DB probe sequence inside a transaction, ensuring safe replay on worker restarts.

---

## 5. Data Retention Flow

Scheduled daily BullMQ job (`retention-cleanup`) deletes expired rows in bounded batches (e.g., `5,000` rows/batch with short sleep) to avoid PostgreSQL table locks on low-RAM hardware:

| Data Type | Default Retention | Configurable Env Var |
| --- | --- | --- |
| Raw `LogEntry` | 14 days (or per-project override) | `LOG_RETENTION_DAYS` |
| Raw `HealthCheckResult` | 30 days | `METRIC_RETENTION_DAYS` |
| Raw `MetricPoint` | 30 days | `METRIC_RETENTION_DAYS` |
| Expired `RefreshToken` / Reset / Verify tokens | 24 hours past expiry | Hardcoded cleanup |
| `AuditLog` | 90 days | `AUDIT_RETENTION_DAYS` |
| `Incident` & `IncidentTimelineEvent` | Retained until manually deleted (compact metadata) | — |
