# Monitoring Scheduler Architecture (Phase 4B)

TracePilot AI runs continuous background health monitoring inside `apps/worker` using **BullMQ `5.81.6` Job Schedulers** (`Queue.upsertJobScheduler`), backed by **PostgreSQL** as the authoritative configuration store and **Redis** for queueing, heartbeats, and distributed locking.

---

## 1. Architecture Overview

```mermaid
flowchart LR
    API["apps/api<br/>Service CRUD / Pause / Resume"] -->|"Updates next_check_at &<br/>service_monitoring_windows"| PG["PostgreSQL 16<br/>(Authoritative State)"]
    Ctrl["tracepilot-monitoring-control<br/>BullMQ Job Schedulers"] -->|"dispatch-due-services (5s)"| Disp["monitoring.dispatcher.ts<br/>FOR UPDATE SKIP LOCKED"]
    Ctrl -->|"cleanup-expired-checks (1h)"| Ret["runRetentionCleanup()<br/>Bounded DELETE batches"]
    Disp -->|"Claims due batch +<br/>coalesces missed slots"| PG
    Disp -->|"Minimal payload jobId:<br/>sched-uuid-ver-epoch"| Q["tracepilot-health-checks<br/>Dedicated Probe Queue"]
    Q -->|"Bounded concurrency"| Proc["monitoring.processor.ts<br/>Shared Redis lock + probe"]
    Proc -->|"Reloads config +<br/>ON CONFLICT DO NOTHING"| PG
    Proc -->|"Pinned HTTP/HTTPS probe<br/>(outside DB tx)"| Target["Authorized Target"]
    Proc -->|"TTL Heartbeats"| R["Redis 7<br/>(Lock & Diagnostics)"]
    CLI["npm run monitoring:status"] -->|"Reads heartbeats,<br/>counts & schedulers"| R
```

---

## 2. Two-Queue Isolation Design

1. **`tracepilot-monitoring-control`** (concurrency `1`):
   - `monitoring-dispatch-scheduler` (`dispatch-due-services`, default every `5000ms`)
   - `monitoring-retention-scheduler` (`cleanup-expired-checks`, default every `3600000ms`)
   - Registered via `controlQueue.upsertJobScheduler(...)`, guaranteeing idempotency across worker restarts and multiple replicas.
2. **`tracepilot-health-checks`** (concurrency `MONITORING_WORKER_CONCURRENCY`, default `4`):
   - Executes individual service probes.
   - Separated from `tracepilot-email` and `tracepilot-smoke` so email delivery and monitoring never starve each other.
   - Separated from `tracepilot-monitoring-control` so slow HTTP probes never delay dispatcher ticks.

---

## 3. Database Scheduling Model

Added via additive migration `20261220140000_add_service_scheduling_and_windows`:

### `monitored_services` Scheduling Columns
| Column | Type | Purpose |
| --- | --- | --- |
| `next_check_at` | `TIMESTAMPTZ` | Next anchored due timestamp (`NULL` when paused/archived) |
| `last_scheduled_at` | `TIMESTAMPTZ` | Most recent scheduled slot dispatched to BullMQ |
| `last_scheduled_check_at` | `TIMESTAMPTZ` | Most recent completed scheduled check timestamp |
| `scheduling_lease_until` | `TIMESTAMPTZ` | Short dispatch lease preventing double-claiming between DB claim and Redis enqueue |

### `service_monitoring_windows` (Interval & Pause History)
Tracks immutable windows (`started_at`, `ended_at`, `configuration_version`, `check_interval_seconds`, `is_enabled`) updated atomically on service create, interval/probe change, pause, resume, and archive. Historical expected checks and coverage percentages are computed strictly against these windows rather than assuming the current interval applied historically.

---

## 4. Job Payload & Identifier Format

- **Job ID / `executionId`:** `sched-<serviceUuid>-<configurationVersion>-<slotEpochSeconds>`
  - Contains **no colons** (BullMQ forbids `:` in custom job IDs).
  - Uniquely indexed in PostgreSQL (`health_checks.execution_id`), independent of Redis job retention.
- **Minimal Payload (Zero Secrets / URLs):**
  ```json
  {
    "serviceId": "uuid",
    "configurationVersion": 1,
    "scheduledAt": "2026-12-20T12:00:00.000Z",
    "executionId": "sched-uuid-1-1766232000"
  }
  ```
  The worker reloads authoritative `targetUrl`, `httpMethod`, `expectedStatusCode`, thresholds, and active parent flags directly from PostgreSQL immediately before probing.
