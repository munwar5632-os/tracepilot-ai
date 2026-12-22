# Monitoring Reliability, Concurrency & Retention (Phase 4B)

This document describes the delivery guarantees, failure recovery paths, concurrency protections, and retention policy for TracePilot AI's continuous monitoring pipeline.

---

## 1. Delivery Guarantees (Honest Contract)

- **Scheduling:** At-least-once dispatch from PostgreSQL to BullMQ using `FOR UPDATE SKIP LOCKED` + short `scheduling_lease_until`.
- **Network Probes:** Best-effort single execution per slot (distributed systems cannot guarantee mathematically *exactly-once* HTTP requests across crashes occurring mid-socket).
- **State Persistence:** **At-most-once state transition per `executionId`**, enforced by PostgreSQL `UNIQUE (execution_id)` + `INSERT ... ON CONFLICT (execution_id) DO NOTHING` inside a transaction locking the `monitored_services` row `FOR UPDATE`.

---

## 2. Failure & Recovery Matrix

| Scenario | Behavior |
| --- | --- |
| **Worker restarts** | BullMQ Job Schedulers persist in Redis; `upsertJobScheduler` is idempotent and registers no duplicates. Pending jobs resume automatically. |
| **Redis enqueue fails during dispatch** | `markServiceDispatched` is skipped and `releaseServiceLease` clears `scheduling_lease_until`; the next dispatcher tick automatically retries claiming the due service. |
| **Worker offline for multiple intervals** | `computeNextAnchoredSlot()` advances in exact multiples of `intervalSeconds` and **coalesces obsolete missed slots**, enqueueing only the latest slot (no catch-up flood). Missing coverage is accurately reported as `missingChecks`. |
| **Target returns HTTP 503 or times out** | Treated as a legitimate `FAILURE` observation (`UNEXPECTED_STATUS` / `TIMEOUT`); the BullMQ job completes normally and is **never** retried as a queue infrastructure error. |
| **Manual + scheduled check overlap** | Both acquire the same Redis lock (`<lockPrefix>:lock:<serviceId>`) with random ownership token, TTL, and Lua conditional `DEL` release. Manual requests return `409 CHECK_IN_PROGRESS`; scheduled jobs throw retryable `CHECK_LOCK_CONTENDED` for bounded backoff retry. |
| **Duplicate BullMQ redelivery** | Fast-path `hasExecutionId()` skips already persisted executions; DB `ON CONFLICT (execution_id) DO NOTHING` guarantees duplicate deliveries never alter counters. |
| **Config changed, paused, or archived mid-flight** | Processor checks live `isEnabled`, parent `archivedAt`, and `configurationVersion`. If changed before persistence, the check row is recorded without overwriting newer service status. |
| **Internal error or policy rejection** | Persisted with `INTERNAL_ERROR` or `TARGET_DISALLOWED`; excluded from `consecutiveFailures`, state transitions, and statistics denominators. |

---

## 3. Data Retention Policy

- Default retention: **`MONITORING_RETENTION_DAYS=30`** (validated integer `1..365`).
- Executed periodically by `monitoring-retention-scheduler` in bounded batches (`MONITORING_CLEANUP_BATCH_SIZE=500`, max 20 batches per run).
- Deletes **only** expired rows from `health_checks` (`WHERE started_at < cutoff ORDER BY started_at ASC LIMIT batchSize`).
- Never deletes `monitored_services`, `service_monitoring_windows`, `environments`, `projects`, `workspaces`, or `users`.
- Impact on statistics: historical queries beyond the retention window reflect only retained checks; empty windows explicitly return `null` percentages and `hasSufficientData: false`.

---

## 4. Pipeline Diagnostics (`npm run monitoring:status`)

```powershell
npm run monitoring:status
```

Checks Redis TTL heartbeats (`schedulerHeartbeat`, `workerHeartbeat`), active BullMQ Job Schedulers, and `tracepilot-health-checks` queue counts (`waiting`, `active`, `delayed`, `failed`, `completed`). Reports `DEGRADED` and exits non-zero whenever heartbeats are stale/missing or schedulers are absent — never marking the worker healthy merely because Redis is reachable.
