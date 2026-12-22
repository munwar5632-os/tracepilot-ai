# Service Monitoring API (Phase 4A)

Base path:
```text
/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/services
```

All endpoints require:
- Valid Bearer JWT access token (`Authorization: Bearer <token>`)
- Verified email address (`403` if unverified)
- Active membership in `:workspaceId` (`404` for outsiders or archived parents to prevent cross-tenant existence leakage)
- State-changing requests (`POST`, `PATCH`) enforce CSRF header (`X-TracePilot-CSRF: 1`) when cookie-based auth rules apply.

---

## 1. Permissions Matrix

| Endpoint | Permission | ADMIN | DEVELOPER | VIEWER |
| --- | --- | :---: | :---: | :---: |
| `POST /` | `SERVICE_CREATE` | ✅ | ✅ | ❌ |
| `GET /` | `SERVICE_READ` | ✅ | ✅ | ✅ |
| `GET /:serviceId` | `SERVICE_READ` | ✅ | ✅ | ✅ |
| `PATCH /:serviceId` | `SERVICE_UPDATE` | ✅ | ✅ | ❌ |
| `POST /:serviceId/pause` | `SERVICE_PAUSE` | ✅ | ✅ | ❌ |
| `POST /:serviceId/resume` | `SERVICE_RESUME` | ✅ | ✅ | ❌ |
| `POST /:serviceId/archive` | `SERVICE_ARCHIVE` | ✅ | ❌ | ❌ |
| `POST /:serviceId/check-now` | `SERVICE_CHECK` | ✅ | ✅ | ❌ |
| `GET /:serviceId/checks` | `HEALTH_HISTORY_READ` | ✅ | ✅ | ✅ |
| `GET /:serviceId/health-summary` | `HEALTH_HISTORY_READ` | ✅ | ✅ | ✅ |

---

## 2. Endpoints

### `POST /services` — Register Monitored Service
Registers an authorized HTTP/HTTPS service with initial `currentStatus: "UNKNOWN"` and `configurationVersion: 1`.

**Request Body:**
```json
{
  "name": "TracePilot Demo API",
  "slug": "demo-api",
  "description": "Local demo target",
  "serviceType": "HTTP_API",
  "targetUrl": "http://127.0.0.1:4200/health",
  "httpMethod": "GET",
  "expectedStatusCode": 200,
  "checkIntervalSeconds": 30,
  "timeoutMs": 5000,
  "failureThreshold": 2,
  "recoveryThreshold": 2
}
```

- `slug` is optional (auto-generated lowercase kebab-case if omitted; unique per environment).
- `serviceType`: `HTTP_API` | `WEB_APPLICATION` | `HEALTH_ENDPOINT` (default `HTTP_API`).
- `httpMethod`: `GET` | `HEAD` (default `GET`).
- `expectedStatusCode`: `100..599` (default `200`).
- `checkIntervalSeconds`: `15..3600` (default `30`).
- `timeoutMs`: `1000..10000` (default `5000`), must satisfy `timeoutMs < checkIntervalSeconds * 1000`.
- `failureThreshold` / `recoveryThreshold`: `1..10` (defaults `3` / `2`).
- `targetUrl` must exactly match an entry in `MONITORING_APPROVED_TARGETS` and satisfy SSRF policy.

**Responses:** `201 Created`, `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 SERVICE_SLUG_CONFLICT`.

---

### `GET /services` — List Environment Services
Supports cursor pagination and optional filtering.

**Query Params:** `limit` (`1..100`, default `20`), `cursor`, `search`, `status` (`UNKNOWN|HEALTHY|DEGRADED|DOWN|PAUSED`), `serviceType`.

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": [ { "id": "uuid", "name": "TracePilot Demo API", "currentStatus": "UNKNOWN", "..." : "..." } ],
  "pagination": { "mode": "cursor", "nextCursor": null, "hasMore": false, "limit": 20 },
  "requestId": "req_..."
}
```

---

### `GET /services/:serviceId` — Get Service Details
Returns `200 { success: true, data: { service } }` or `404` if missing, archived, or outside scope.

---

### `PATCH /services/:serviceId` — Update Service Configuration
Partially updates service metadata or probe settings. At least one field is required. Changing `targetUrl`, `httpMethod`, or `expectedStatusCode` increments `configurationVersion`, resets consecutive counters, clears `lastLatencyMs`, and resets `currentStatus` to `UNKNOWN` (or remains `PAUSED` if disabled).

**Responses:** `200 OK`, `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 NOT_FOUND`.

---

### `POST /services/:serviceId/pause` — Pause Monitoring
Sets `isEnabled = false`, `currentStatus = "PAUSED"`, and increments `configurationVersion`. Manual checks return `409 SERVICE_PAUSED`.

### `POST /services/:serviceId/resume` — Resume Monitoring
Sets `isEnabled = true`, `currentStatus = "UNKNOWN"`, zeroes consecutive counters, and increments `configurationVersion`.

### `POST /services/:serviceId/archive` — Archive Service (`ADMIN` only)
Soft-archives the service (`archivedAt = now()`, `isEnabled = false`, increments `configurationVersion`). Subsequent `GET` returns `404`, while all `health_checks` rows remain preserved in PostgreSQL.

---

### `POST /services/:serviceId/check-now` — Run Manual Health Check
Executes a real, policy-verified HTTP/HTTPS probe immediately (outside DB transactions), persists the `health_checks` record, and applies the deterministic health-state transition if `configurationVersion` still matches.

**Optional Request Body:**
```json
{
  "executionId": "manual-run-001"
}
```
(`8..128` chars matching `^[A-Za-z0-9:_-]+$`; auto-generated if omitted.)

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "check": {
      "id": "uuid",
      "serviceId": "uuid",
      "configurationVersion": 1,
      "executionId": "manual-run-001",
      "triggerType": "MANUAL",
      "scheduledAt": null,
      "startedAt": "2026-12-20T12:00:00.000Z",
      "completedAt": "2026-12-20T12:00:00.012Z",
      "latencyMs": 12,
      "httpStatusCode": 200,
      "outcome": "SUCCESS",
      "failureCategory": null,
      "safeErrorMessage": null,
      "createdAt": "2026-12-20T12:00:00.012Z"
    },
    "service": { "currentStatus": "HEALTHY", "consecutiveSuccesses": 1, "..." : "..." }
  },
  "requestId": "req_..."
}
```

**Notable Error Codes:**
- `409 SERVICE_PAUSED` — Monitoring is paused.
- `409 DUPLICATE_EXECUTION_ID` — Supplied `executionId` already exists.
- `409 CHECK_IN_PROGRESS` — Another manual check holds the Redis lock for this service.
- `429 RATE_LIMITED` — Per-service manual cooldown active (includes `Retry-After`).

---

### `GET /services/:serviceId/checks` — Health Check History
Cursor-paginated history ordered newest first (`startedAt DESC, id DESC`).

**Query Params:** `limit` (`1..100`, default `20`), `cursor`, `from` (ISO 8601), `to` (ISO 8601), `outcome` (`SUCCESS|FAILURE`), `failureCategory` (`TIMEOUT|CONNECTION_ERROR|DNS_ERROR|TLS_ERROR|UNEXPECTED_STATUS|TARGET_DISALLOWED|INTERNAL_ERROR`), `triggerType` (`MANUAL|SCHEDULED`).

---

### `GET /services/:serviceId/health-summary` — Health Summary
Returns current state plus aggregate metrics computed from eligible checks (excluding `INTERNAL_ERROR` and `TARGET_DISALLOWED`), broken out separately for `manual` and `scheduled` runs.

When no eligible checks exist, `checkSuccessPercentage` and `averageLatencyMs` are `null` and `hasSufficientData` is `false`.

---

## 3. Environment Deletion Protection
Attempting to delete an environment (`DELETE /environments/:environmentId`) that owns any `monitored_services` or historical `health_checks` returns:
- **`409 Conflict`** with error code `ENVIRONMENT_HAS_SERVICES`.

---

## 4. Audit Events Recorded
- `SERVICE_CREATED`
- `SERVICE_UPDATED`
- `SERVICE_PAUSED`
- `SERVICE_RESUMED`
- `SERVICE_ARCHIVED`
- `SERVICE_MANUAL_CHECK_REQUESTED`
