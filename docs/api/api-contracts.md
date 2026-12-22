# API & WebSocket Contracts

Base URL (local dev): `http://localhost:4000/api/v1`
WebSocket URL (local dev): `ws://localhost:4000` (Socket.IO)

> Exact payloads will be enforced by shared Zod schemas (`packages/validation`) and mirrored in Pydantic v2 (`apps/ai-service`).

---

## 1. General Conventions

### 1.1 Standard Success Response Envelope
Single resource:
```json
{
  "data": { "id": "uuid", "name": "payments-api" },
  "meta": { "requestId": "req_01J..." }
}
```
Paginated collection (offset for small lists, cursor for high-volume logs):
```json
{
  "data": [ { "...": "..." } ],
  "pagination": {
    "mode": "cursor",
    "nextCursor": "eyJ0cyI6IjIwMjYtMTItMTlUMTU6MDA6MDBaIiwiaWQiOiJ1dWlkIn0=",
    "hasMore": true,
    "limit": 50
  },
  "meta": { "requestId": "req_01J..." }
}
```

### 1.2 Standard Error Envelope
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request parameters",
    "details": [
      { "field": "healthCheckUrl", "message": "URL must use http or https" }
    ],
    "requestId": "req_01J..."
  }
}
```

Standard HTTP status codes: `200`, `201`, `202` (accepted async job), `204`, `400`, `401`, `403`, `404`, `409`, `413` (payload too large), `422` (semantic validation), `429` (rate limited), `500`, `503` (dependency/AI unavailable).

### 1.3 Authentication & Authorization Levels
- **Public:** No auth required (health probes, register, login, forgot/reset password, email verify).
- **User (JWT):** `Authorization: Bearer <accessToken>` (short-lived, 15m). Refresh token transported in `HttpOnly; SameSite=Lax` cookie.
- **Project RBAC:** Every `/projects/:projectId/*` route verifies membership and minimum role:
  - `VIEWER`: Read services, logs, metrics, incidents, investigations, knowledge base.
  - `DEVELOPER`: Everything `VIEWER` can do + create/edit services, acknowledge/resolve incidents, trigger AI investigations, upload docs.
  - `ADMIN`: Everything `DEVELOPER` can do + manage members/roles, rotate/revoke API keys, delete projects/services, configure retention, view audit logs.
- **Ingest API Key:** `X-API-Key: tp_live_...` (scoped to one service + project).
- **Internal Service Token:** `X-Internal-Service-Token` for `apps/api` ↔ `apps/ai-service` traffic (never exposed externally).

---

## 2. REST API Endpoints (`/api/v1`)

### 2.1 System Health
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/healthz` | Public | Liveness check (process up) |
| `GET` | `/readyz` | Public | Readiness check (DB + Redis; reports `aiService` status as optional) |
| `GET` | `/metrics` | Token/Internal | Prometheus scrape endpoint (when `PROMETHEUS_ENABLED=true`) |

### 2.2 Authentication & Sessions (`/auth`)
> **Phase 2D Status:** Registration, login (JWT + rotating `HttpOnly` refresh cookie), refresh rotation/reuse detection, logout, logout-all, `/auth/me`, session listing/revocation, **email verification, resend verification, forgot password, and password reset** (via Mailpit + BullMQ transactional outbox) are **implemented**. See [authentication.md](authentication.md), [authentication-flow.md](../architecture/authentication-flow.md), [email-verification-flow.md](../architecture/email-verification-flow.md), and [password-reset-flow.md](../architecture/password-reset-flow.md).

| Method | Path | Auth | Status | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/auth/register` | Public | **Phase 2B/2D** | Register account + atomic personal workspace, `ADMIN` membership & `VERIFY_EMAIL` outbox row (generic `202`) |
| `POST` | `/auth/login` | Public + CSRF | **Phase 2C** | Verify Argon2id credentials, create session, return HS256 JWT + `HttpOnly` cookie |
| `POST` | `/auth/refresh` | Cookie + CSRF | **Phase 2C** | Rotate refresh token (`FOR UPDATE` row lock + replay family revocation) |
| `POST` | `/auth/logout` | Cookie + CSRF | **Phase 2C** | Idempotently revoke current session (supports expired access token) |
| `POST` | `/auth/logout-all` | Bearer + CSRF | **Phase 2C** | Revoke all active sessions for current user |
| `GET` | `/auth/me` | Bearer | **Phase 2C** | Current user profile from PostgreSQL |
| `GET` | `/auth/sessions` | Bearer | **Phase 2C** | List active sessions for current user |
| `DELETE` | `/auth/sessions/:sessionId` | Bearer + CSRF | **Phase 2C** | Revoke one owned session (`404` for missing/other-user) |
| `POST` | `/auth/verify-email` | Public | **Phase 2D** | Consume single-use verification token (`POST`-only; `200` / `400 INVALID_OR_EXPIRED_TOKEN`) |
| `POST` | `/auth/resend-verification` | Public | **Phase 2D** | Queue new verification email if eligible (generic `202`, IP + account + cooldown limited) |
| `POST` | `/auth/forgot-password` | Public | **Phase 2D** | Queue password reset email if eligible (generic `202`, no session revocation) |
| `POST` | `/auth/reset-password` | Public | **Phase 2D** | Reset password, revoke all active sessions & refresh tokens, clear cookie & queue notification |

### 2.3 Workspaces, Members, Projects, Environments & Audit Logs (Phase 2E — Implemented)
> **Implemented paths:** All endpoints below are live under `/api/v1/workspaces/*` using live PostgreSQL RBAC (`ADMIN`, `DEVELOPER`, `VIEWER`), verified-email enforcement (`403`), non-disclosure (`404` for unauthorized/archived workspaces), deterministic cursor pagination (`default 20`, `max 100`), and `FOR UPDATE` last-admin protection. See [workspaces.md](workspaces.md), [projects.md](projects.md), [authorization-flow.md](../architecture/authorization-flow.md), and [workspace-isolation.md](../architecture/workspace-isolation.md).

| Method | Path | Permission / Gate | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/workspaces` | Verified user | **Phase 2E** | List active workspaces where current user has membership |
| `POST` | `/workspaces` | Verified user | **Phase 2E** | Create workspace + creator `ADMIN` membership atomically |
| `GET` | `/workspaces/:workspaceId` | `WORKSPACE_READ` | **Phase 2E** | Workspace details (active only; `404` if unauthorized/archived) |
| `PATCH` | `/workspaces/:workspaceId` | `WORKSPACE_UPDATE` (`ADMIN`) | **Phase 2E** | Update workspace settings (`name`) |
| `POST` | `/workspaces/:workspaceId/archive` | `WORKSPACE_ARCHIVE` (`ADMIN`) | **Phase 2E** | Soft-archive workspace (`archivedAt = now()`) |
| `GET` | `/workspaces/:workspaceId/members` | `MEMBER_READ` | **Phase 2E** | Paginated workspace members |
| `POST` | `/workspaces/:workspaceId/members` | `MEMBER_ADD` (`ADMIN`) | **Phase 2E** | Add existing active verified user by email |
| `PATCH` | `/workspaces/:workspaceId/members/:memberId` | `MEMBER_UPDATE_ROLE` (`ADMIN`) | **Phase 2E** | Change member role (last-admin protected) |
| `DELETE` | `/workspaces/:workspaceId/members/:memberId` | `MEMBER_REMOVE` (`ADMIN`) | **Phase 2E** | Remove member (last-admin protected) |
| `GET` | `/workspaces/:workspaceId/projects` | `PROJECT_READ` | **Phase 2E** | Paginated active projects in workspace |
| `POST` | `/workspaces/:workspaceId/projects` | `PROJECT_CREATE` (`ADMIN`, `DEVELOPER`) | **Phase 2E** | Create project + default `Development` environment atomically |
| `GET` | `/workspaces/:workspaceId/projects/:projectId` | `PROJECT_READ` | **Phase 2E** | Project details (`404` cross-workspace/archived) |
| `PATCH` | `/workspaces/:workspaceId/projects/:projectId` | `PROJECT_UPDATE` (`ADMIN`, `DEVELOPER`) | **Phase 2E** | Update project `name`/`description` |
| `POST` | `/workspaces/:workspaceId/projects/:projectId/archive` | `PROJECT_ARCHIVE` (`ADMIN`) | **Phase 2E** | Soft-archive project |
| `GET` | `/workspaces/:workspaceId/projects/:projectId/environments` | `ENVIRONMENT_READ` | **Phase 2E** | List environments for active project |
| `POST` | `/workspaces/:workspaceId/projects/:projectId/environments` | `ENVIRONMENT_CREATE` (`ADMIN`, `DEVELOPER`) | **Phase 2E** | Create environment (`DEVELOPMENT`/`STAGING`/`PRODUCTION`/`CUSTOM`) |
| `GET` | `/workspaces/:workspaceId/projects/:projectId/environments/:environmentId` | `ENVIRONMENT_READ` | **Phase 2E** | Environment details (parent workspace + project verified) |
| `PATCH` | `/workspaces/:workspaceId/projects/:projectId/environments/:environmentId` | `ENVIRONMENT_UPDATE` (`ADMIN`, `DEVELOPER`) | **Phase 2E** | Update environment `name`/`type` |
| `DELETE` | `/workspaces/:workspaceId/projects/:projectId/environments/:environmentId` | `ENVIRONMENT_DELETE` (`ADMIN`, `DEVELOPER`) | **Phase 2E** | Delete environment (`409` if last remaining) |
| `GET` | `/workspaces/:workspaceId/audit-logs` | `AUDIT_LOG_READ` (`ADMIN`) | **Phase 2E** | Read-only cursor-paginated workspace audit trail |

> *Future Monitoring Routes:* `/projects/:projectId/services`, `/logs`, `/metrics`, `/incidents`, `/documents`, and `/notifications` will be mounted in Phase 3+ following the same workspace isolation model.

### 2.4 Service Monitoring & Health Checks (Phase 4A — Implemented)
> **Implemented base path:** `/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/services`. See [services.md](services.md), [service-monitoring.md](../architecture/service-monitoring.md), and [tracepilot-monitoring.postman_collection.json](tracepilot-monitoring.postman_collection.json).

| Method | Path | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/.../services` | `SERVICE_CREATE` | **Phase 4A** | Register authorized service (exact allowlist + SSRF policy; `UNKNOWN`) |
| `GET` | `/.../services` | `SERVICE_READ` | **Phase 4A** | Cursor-paginated active services (`search`, `status`, `serviceType`) |
| `GET` | `/.../services/:serviceId` | `SERVICE_READ` | **Phase 4A** | Service details (`404` if missing/archived/unauthorized) |
| `PATCH` | `/.../services/:serviceId` | `SERVICE_UPDATE` | **Phase 4A** | Update configuration (increments `configurationVersion` on probe change) |
| `POST` | `/.../services/:serviceId/pause` | `SERVICE_PAUSE` | **Phase 4A** | Pause monitoring (`PAUSED`) |
| `POST` | `/.../services/:serviceId/resume` | `SERVICE_RESUME` | **Phase 4A** | Resume monitoring (resets to `UNKNOWN`) |
| `POST` | `/.../services/:serviceId/archive` | `SERVICE_ARCHIVE` (`ADMIN`) | **Phase 4A** | Soft-archive service (preserves `health_checks` history) |
| `POST` | `/.../services/:serviceId/check-now` | `SERVICE_CHECK` | **Phase 4A** | Run real manual HTTP/HTTPS probe (`lock`, `cooldown`, `executionId`) |
| `GET` | `/.../services/:serviceId/checks` | `HEALTH_HISTORY_READ` | **Phase 4A** | Cursor-paginated probe history (`outcome`, `failureCategory`, `triggerType`, `from`, `to`) |
| `GET` | `/.../services/:serviceId/health-summary` | `HEALTH_HISTORY_READ` | **Phase 4A** | Current state + eligible check aggregates (`manual` vs `scheduled`) |

*(Planned for later phases: service dependencies and API keys.)*

### 2.5 Telemetry Ingestion (External Apps → TracePilot API)
| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/ingest/logs` | `X-API-Key` | Batch ingest up to 100 structured log entries (redacted server-side) |
| `POST` | `/ingest/metrics` | `X-API-Key` | Batch ingest up to 200 metric data points |

### 2.6 Logs & Metrics Querying
| Method | Path | Min Role | Description |
| --- | --- | --- | --- |
| `GET` | `/projects/:projectId/logs` | `VIEWER` | Filter by `serviceId`, `level`, `search`, `correlationId`, `from`, `to` (cursor pagination) |
| `GET` | `/projects/:projectId/logs/:logId` | `VIEWER` | Single log entry details (used by evidence jumps) |
| `GET` | `/projects/:projectId/metrics` | `VIEWER` | Query time-series metrics (`serviceId`, `name`, `from`, `to`, `bucket`) |
| `GET` | `/projects/:projectId/overview` | `VIEWER` | Aggregated KPIs: uptime, error rate, active incidents, service health summary |

### 2.7 Incidents & AI Investigations
| Method | Path | Min Role | Description |
| --- | --- | --- | --- |
| `GET` | `/projects/:projectId/incidents` | `VIEWER` | List incidents filtered by `status`, `severity`, `serviceId`, `from`, `to` |
| `GET` | `/projects/:projectId/incidents/:incidentId` | `VIEWER` | Incident detail + timeline + latest investigation summary |
| `POST` | `/projects/:projectId/incidents/:incidentId/acknowledge` | `DEVELOPER` | Transition `OPEN` → `ACKNOWLEDGED` |
| `POST` | `/projects/:projectId/incidents/:incidentId/resolve` | `DEVELOPER` | Manually resolve incident with note |
| `POST` | `/projects/:projectId/incidents/:incidentId/notes` | `DEVELOPER` | Add human note to timeline |
| `GET` | `/projects/:projectId/incidents/:incidentId/investigations` | `VIEWER` | List investigation runs for incident |
| `POST` | `/projects/:projectId/incidents/:incidentId/investigations` | `DEVELOPER` | Trigger AI investigation (`202`; returns `503` if AI disabled/offline) |
| `GET` | `/projects/:projectId/investigations/:runId` | `VIEWER` | Full run output, evidence refs, tool execution audit |
| `POST` | `/projects/:projectId/investigations/:runId/messages` | `DEVELOPER` | Follow-up conversational question |
| `GET` | `/projects/:projectId/investigations/:runId/messages` | `VIEWER` | List conversation thread |

### 2.8 Knowledge Base (RAG)
| Method | Path | Min Role | Description |
| --- | --- | --- | --- |
| `GET` | `/projects/:projectId/documents` | `VIEWER` | List uploaded troubleshooting docs & embedding status |
| `POST` | `/projects/:projectId/documents` | `DEVELOPER` | Upload `.md`, `.txt`, or `.pdf` (<= 10 MB; queued for embedding) |
| `GET` | `/projects/:projectId/documents/:docId` | `VIEWER` | Document metadata & chunk count |
| `DELETE` | `/projects/:projectId/documents/:docId` | `ADMIN` | Delete document & cascade-delete vector chunks |
| `POST` | `/projects/:projectId/documents/search` | `VIEWER` | Test semantic RAG retrieval (returns ranked chunks + scores) |

### 2.9 Notifications
| Method | Path | Auth / Role | Description |
| --- | --- | --- | --- |
| `GET` | `/notifications` | User | List current user's notifications (`unreadOnly`, pagination) |
| `POST` | `/notifications/:id/read` | User | Mark notification as read |
| `POST` | `/notifications/read-all` | User | Mark all unread as read |
| `GET` | `/projects/:projectId/notification-preferences` | `VIEWER` | Get user's preferences for project |
| `PUT` | `/projects/:projectId/notification-preferences` | `VIEWER` | Update in-app/email alert preferences |

### 2.10 Internal API (API ↔ AI Service Only)
Protected by `X-Internal-Service-Token`; never routed through public reverse proxy:
- `POST /api/v1/internal/mcp/incidents/details`
- `POST /api/v1/internal/mcp/services/health-history`
- `POST /api/v1/internal/mcp/logs/query`
- `POST /api/v1/internal/mcp/metrics/query`
- `POST /api/v1/internal/mcp/services/dependencies`
- `POST /api/v1/internal/mcp/incidents/similar`

---

## 3. WebSocket Events (Socket.IO)

Clients authenticate on handshake (`auth: { token: accessToken }`). Joining a room (`project:join`) verifies membership server-side before subscribing to `project:{projectId}`.

| Direction | Event Name | Payload Summary |
| --- | --- | --- |
| Client → Server | `project:join` | `{ projectId }` |
| Client → Server | `project:leave` | `{ projectId }` |
| Server → Client | `service:health` | `{ serviceId, status, responseTimeMs, httpStatusCode, checkedAt }` |
| Server → Client | `log:created` | `{ id, serviceId, level, message, correlationId, timestamp }` |
| Server → Client | `incident:opened` | `{ incidentId, serviceId, severity, title, openedAt }` |
| Server → Client | `incident:updated` | `{ incidentId, status, severity, occurrenceCount, lastSeenAt }` |
| Server → Client | `incident:resolved` | `{ incidentId, resolutionType, resolvedAt }` |
| Server → Client | `investigation:progress` | `{ runId, incidentId, step, status, toolName? }` |
| Server → Client | `investigation:completed` | `{ runId, incidentId, summary, confidence }` |
| Server → Client | `notification:new` | `{ id, type, title, incidentId, createdAt }` |
| Server → Client | `system:ai_status` | `{ status: "online" | "degraded" | "offline" }` |
