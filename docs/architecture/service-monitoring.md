# Service Monitoring Architecture (Phase 4A)

This document defines the architecture, security model, probe engine, and health-state lifecycle for TracePilot AI's service monitoring foundation.

> **Scope Boundary:** Phase 4A implements service registration, safe manual HTTP/HTTPS health checks, history persistence, health summary aggregation, and the standalone local demo service. Continuous BullMQ scheduling belongs to **Phase 4B**, and the monitoring dashboard UI / real-time updates belong to **Phase 4C**.

---

## 1. Component Architecture

```mermaid
flowchart LR
    Client["Client / API Consumer"] -->|"Bearer JWT + X-TracePilot-CSRF: 1"| API["apps/api<br/>services & health-checks modules"]
    API -->|"RBAC & Verified Email"| Authz["AuthorizationService<br/>(Live PostgreSQL Membership)"]
    API -->|"Target Policy & Probe"| Pkg["@tracepilot/monitoring<br/>(target-policy, http-probe, health-state)"]
    API -->|"Lock & Cooldown (NX EX)"| Redis["Redis 7<br/>(127.0.0.1:6380)"]
    API -->|"Prisma Tx (no HTTP inside tx)"| PG["PostgreSQL 16<br/>(monitored_services, health_checks)"]
    Pkg -->|"Pinned IP, zero redirects/body"| Target["Authorized HTTP/HTTPS Target<br/>(e.g. demo-service 127.0.0.1:4200)"]
```

### Package & Module Ownership
- **`packages/monitoring` (`@tracepilot/monitoring`):** Pure, reusable monitoring primitives shared by `apps/api` (Phase 4A) and `apps/worker` (Phase 4B):
  - `src/target-policy.ts`: Strict canonical URL parsing, exact allowlist matching, IP classification, DNS resolution, and rebinding defense.
  - `src/http-probe.ts`: Native Node.js `http`/`https` probe runner (`GET`/`HEAD` only, `agent: false`, DNS-pinned socket lookup, TLS `servername` + `rejectUnauthorized: true`, zero redirects/cookies/auth/proxies, monotonic `performance.now()` latency, bounded response drain).
  - `src/health-state.ts`: Pure deterministic health state transition calculator.
- **`apps/api/src/modules/services/`:** Service CRUD, pause/resume, archive, config versioning, and audit logging.
- **`apps/api/src/modules/health-checks/`:** Manual check coordination (Redis lock + cooldown), probe execution outside DB transactions, atomic check persistence + version-guarded state updates, cursor-paginated history, and accurate summaries.
- **`examples/demo-service/`:** Isolated loopback-only HTTP target (`127.0.0.1:4200`) for deterministic local testing.

---

## 2. Target Authorization & SSRF Defense

TracePilot AI enforces a **default-deny exact allowlist** rather than a permissive blocklist:

1. **Strict Canonical URL Parsing:** Rejects leading/trailing whitespace, control characters (`\r`, `\n`, `\t`, `\0`), non-`http:`/`https:` schemes, embedded credentials, query strings (`?`), fragments (`#`), trailing-dot hostnames, and ambiguous paths (`//`).
2. **Exact Tuple Match:** A target is authorized only if `(protocol, hostname, port, pathname)` matches an entry in `MONITORING_APPROVED_TARGETS`.
3. **Unconditionally Blocked Addresses:** Cloud metadata / link-local (`169.254.0.0/16`, `fe80::/10`), unspecified (`0.0.0.0/8`, `::`), multicast/reserved (`224.0.0.0+`, `ff00::/8`), and IPv4-mapped IPv6 variants (`::ffff:...`) are **always blocked**, even if listed in the allowlist.
4. **Loopback & Private Network Policy:**
   - Loopback (`127.0.0.0/8`, `localhost`, `::1`) is allowed **only** when `NODE_ENV !== 'production'` **and** `MONITORING_ALLOW_LOOPBACK_TARGETS=true`.
   - Private/RFC1918/CGNAT/ULA addresses (`10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `fc00::/7`, `fd00::/8`) are rejected.
5. **DNS Rebinding Pinning:** `resolveAndAuthorizeTarget()` resolves DNS immediately prior to connection, validates *every* returned address against policy, and pins the socket `lookup` function to the validated IP while preserving the original `Host` header and TLS `servername` (SNI).

---

## 3. Manual Health Check Execution Lifecycle

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API (HealthCheckService)
    participant DB as PostgreSQL
    participant R as Redis
    participant T as Authorized Target

    C->>A: POST /check-now { executionId? }
    A->>DB: Load active service + check paused state
    opt executionId provided
        A->>DB: Check executionId uniqueness
    end
    A->>A: validateMonitoringTarget(targetUrl, policy)
    A->>R: SET lockKey token NX EX lockTtl
    alt Lock held
        A-->>C: 409 CHECK_IN_PROGRESS
    end
    A->>R: TTL cooldownKey
    alt Cooldown active
        A-->>C: 429 RATE_LIMITED (Retry-After)
    end
    A->>DB: Audit SERVICE_MANUAL_CHECK_REQUESTED
    A->>R: SET cooldownKey 1 EX cooldownSec
    A->>T: executeHttpProbe (OUTSIDE DB tx)
    T-->>A: outcome, httpStatusCode, latencyMs, failureCategory
    A->>DB: BEGIN TX: INSERT health_checks + re-read service
    opt isEnabled && configurationVersion matches
        A->>DB: UPDATE monitored_services (version-guarded)
    end
    A->>DB: COMMIT TX
    A->>R: Lua conditional DEL lockKey
    A-->>C: 200 { check, service }
```

### Key Reliability Guarantees
- **No HTTP I/O Inside DB Transactions:** External probes never hold database connections or row locks.
- **No Raw Response Storage:** Response bodies are drained up to `MONITORING_MAX_RESPONSE_BYTES` and immediately discarded; only status code, latency, category, and sanitized error messages are stored.
- **Stale Result Guard:** Updating `targetUrl`, `httpMethod`, `expectedStatusCode`, pausing, resuming, or archiving increments `configurationVersion`. In-flight checks still persist their historical `health_checks` row, but they never overwrite `monitored_services.currentStatus` if `configurationVersion` changed during execution.
- **Internal Error Separation:** `INTERNAL_ERROR` and `TARGET_DISALLOWED` outcomes do **not** increment `consecutiveFailures`, do **not** mark the service `DOWN`, and are excluded from `checkSuccessPercentage` denominators.

---

## 4. Health State Machine

```mermaid
stateDiagram-v2
    [*] --> UNKNOWN: Registered / Resumed / Probe config updated
    UNKNOWN --> HEALTHY: 1 SUCCESS
    UNKNOWN --> DEGRADED: FAILURE (< failureThreshold)
    UNKNOWN --> DOWN: FAILURE (>= failureThreshold)
    HEALTHY --> DEGRADED: FAILURE (< failureThreshold)
    HEALTHY --> DOWN: FAILURE (failureThreshold == 1)
    DEGRADED --> DOWN: FAILURE (>= failureThreshold)
    DEGRADED --> HEALTHY: SUCCESS (consecutiveSuccesses >= 1)
    DOWN --> DOWN: SUCCESS (< recoveryThreshold)
    DOWN --> HEALTHY: SUCCESS (>= recoveryThreshold)
    UNKNOWN --> PAUSED: Pause
    HEALTHY --> PAUSED: Pause
    DEGRADED --> PAUSED: Pause
    DOWN --> PAUSED: Pause
    PAUSED --> UNKNOWN: Resume
```

- **Pause / Resume Semantics:** Pausing immediately sets `isEnabled = false`, `currentStatus = 'PAUSED'`, increments `configurationVersion`, and rejects manual checks with `409 SERVICE_PAUSED`. Resuming resets to `UNKNOWN` with zeroed consecutive counters so stale pre-pause state cannot mislead operators.
- **Empty History Honesty:** When `totalEligibleChecks === 0`, `getHealthSummary` returns `checkSuccessPercentage: null`, `averageLatencyMs: null`, and `hasSufficientData: false` (never `100%`).

---

## 5. Database Design Highlights

- **Models:** `MonitoredService` (`monitored_services`) and `HealthCheck` (`health_checks`), added via additive migration `20261220120000_add_service_monitoring_foundation`.
- **Compound Foreign Keys:** 3-column (`workspace_id`, `project_id`, `environment_id`) and 4-column (`workspace_id`, `project_id`, `environment_id`, `service_id`) FKs prevent inconsistent parent references at the database layer.
- **PostgreSQL `CHECK` Constraints:** Enforce valid status code range (`100..599`), interval (`15..3600s`), timeout (`1000..10000ms` and `< check_interval_seconds * 1000`), thresholds (`1..10`), `configuration_version >= 1`, non-negative counters/latency, and `completed_at >= started_at`.
- **History Preservation:** `onDelete: Restrict` protects environments with dependent services (`409 ENVIRONMENT_HAS_SERVICES`); archiving sets `archived_at` and preserves all `health_checks` rows.
