# Deterministic Incident Detection, Rules & Management (Phase 7)

## How a Failing API Automatically Becomes an Incident

1. A monitored service experiences a real failure (e.g., scheduled health checks mark it `DOWN`, HTTP `5xx` metrics exceed `10%`, P95 latency exceeds `1000 ms`, or `ERROR`/`FATAL` logs burst to `>= 10` within `60s`).
2. The background BullMQ control worker (or `POST .../incidents/evaluate`) runs the deterministic rule evaluator over a bounded UTC window.
3. Missing telemetry or insufficient sample sizes are skipped explicitly — they never trigger false alarms or falsely resolve active incidents.
4. Once `consecutiveTriggerWindows` is satisfied (and cooldown has elapsed), PostgreSQL atomically opens **one** `OPEN` incident guarded by the partial unique index `incidents_active_auto_dedupe_key`.
5. A `SYSTEM` timeline event (`CREATED_AUTO`) records the triggering rule, observed value, threshold, and window.
6. Developers can acknowledge, investigate, comment, reassign, change severity, manually resolve, or reopen the incident — every step is recorded in the timeline and audit log with optimistic concurrency (`version`).
7. When the service recovers across `consecutiveRecoveryWindows` healthy windows, the incident automatically transitions to `RESOLVED` (`RESOLVED_AUTO`) while preserving its full investigation history.

## Default Built-In Detection Rules

| Rule Type | Default Enabled | Severity | Threshold | Window | Min Sample | Trigger / Recover | Cooldown |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `SERVICE_DOWN` | Yes | `CRITICAL` | `1` (state) | `60s` | `1` | `1 / 1` | `60s` |
| `SERVICE_DEGRADED` | Yes | `MEDIUM` | `1` (window) | `60s` | `1` | `2 / 2` | `180s` |
| `HIGH_SERVER_ERROR_RATE` | Yes | `HIGH` | `10%` | `60s` | `20` reqs | `2 / 2` | `300s` |
| `HIGH_LATENCY` | Yes | `MEDIUM` | `1000 ms` P95 | `60s` | `20` reqs | `2 / 2` | `300s` |
| `ERROR_LOG_BURST` | Yes | `HIGH` | `10` logs | `60s` | `1` | `1 / 2` | `180s` |
| `HIGH_CPU_USAGE` | No | `HIGH` | `85%` (1-core) | `60s` | `1` | `3 / 2` | `300s` |
| `HIGH_MEMORY_USAGE` | No | `HIGH` | `512 MB` RSS | `60s` | `1` | `3 / 2` | `300s` |

**Rule Precedence:** Service-specific override (`service_id = S`) > Environment default (`service_id IS NULL`) > Built-in default.

## Validated State Machine

- `OPEN` → `ACKNOWLEDGED`, `INVESTIGATING`, `RESOLVED`
- `ACKNOWLEDGED` → `INVESTIGATING`, `RESOLVED`, `OPEN`
- `INVESTIGATING` → `RESOLVED`, `ACKNOWLEDGED`
- `RESOLVED` → `OPEN` (reopen)

Invalid transitions return `409 INVALID_STATE_TRANSITION`. Stale `expectedVersion` returns `409 INCIDENT_VERSION_CONFLICT`.

## Permissions (RBAC)

- `INCIDENT_READ`: `ADMIN`, `DEVELOPER`, `VIEWER`
- `INCIDENT_MANAGE`: `ADMIN`, `DEVELOPER`
- `INCIDENT_RULE_MANAGE`: `ADMIN`

## API Endpoints

Base path: `/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId`

- `GET /incidents` — list incidents + status summary (`OPEN`, `ACKNOWLEDGED`, `INVESTIGATING`, `RESOLVED`)
- `POST /incidents` — open manual incident
- `POST /incidents/evaluate` — run deterministic rule evaluation now (`ADMIN`)
- `GET /incidents/:incidentId` — incident details + chronological timeline
- `POST /incidents/:incidentId/acknowledge`
- `POST /incidents/:incidentId/investigate`
- `POST /incidents/:incidentId/resolve`
- `POST /incidents/:incidentId/reopen`
- `PATCH /incidents/:incidentId/assign`
- `PATCH /incidents/:incidentId/severity`
- `POST /incidents/:incidentId/comments`
- `GET /incident-rules?serviceId=` — effective rules with inheritance source
- `PUT /incident-rules` — upsert environment default or service override (`ADMIN`)
