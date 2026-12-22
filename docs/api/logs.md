# Structured Log Ingestion & Log Explorer API (Phase 5)

## Overview

TracePilot AI stores structured JSON logs in PostgreSQL (`log_entries`) with write-only service-scoped ingestion credentials (`service_ingestion_credentials`), pre-persistence redaction, deterministic cursor pagination, and real-time delivery over Socket.IO (`logs:subscribe` / `logs:event`).

## New Permissions

| Permission | ADMIN | DEVELOPER | VIEWER |
| --- | --- | --- | --- |
| `LOG_READ` | Yes | Yes | Yes |
| `INGESTION_CREDENTIAL_READ` | Yes | Yes | No |
| `INGESTION_CREDENTIAL_MANAGE` | Yes | No | No |

## Ingestion Credential Endpoints (Dashboard Auth + Workspace RBAC)

Base path: `/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/services/:serviceId/ingestion-credentials`

- `GET /` — List credentials (masked prefix only; never returns plaintext or hash)
- `POST /` — Generate a new credential (`{ name }`); returns `secret` **once** (`Cache-Control: no-store`)
- `POST /:credentialId/rotate` — Atomically revokes old credential and returns a new `secret` once
- `POST /:credentialId/revoke` — Revokes an active credential

## Machine Ingestion Endpoint

- `POST /api/v1/ingest/logs`
  - Auth header: `X-TracePilot-Key: tpk_<keyId>_<secret>` (or `Authorization: ApiKey ...`)
  - Supports a single JSON event or `{ "events": [...] }` batch (default max `50` events, `256kb` body limit)
  - Scope (`workspaceId`, `projectId`, `environmentId`, `serviceId`) is derived strictly from the authenticated credential
  - Idempotent per `(serviceId, eventId)` using PostgreSQL `ON CONFLICT DO NOTHING`
  - Returns `202`: `{ success: true, data: { accepted, duplicates, total } }`
  - Publishes `logs:event` to Redis Pub/Sub **only after** successful PostgreSQL persistence

### Example PowerShell Request (Placeholders)

```powershell
$headers = @{
  "X-TracePilot-Key" = "tpk_<your-key-id>_<your-secret>"
  "Content-Type"     = "application/json"
}
$body = @{
  eventId   = "evt-$(New-Guid)"
  timestamp = (Get-Date).ToUniversalTime().ToString("o")
  level     = "ERROR"
  message   = "Database connection timed out"
  source    = "database-service"
  requestId = "req-1024"
  traceId   = "trace-2048"
  httpMethod     = "GET"
  httpRoute      = "/api/orders"
  httpStatusCode = 503
  durationMs     = 3200
  errorType      = "DatabaseTimeoutError"
  metadata       = @{ operation = "fetchOrders"; retryCount = 3 }
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:4100/api/v1/ingest/logs" -Headers $headers -Body $body
```

## Log Explorer Query Endpoints (Dashboard Auth + `LOG_READ`)

Base path: `/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/logs`

- `GET /` — Cursor-paginated logs (`timestamp DESC, id DESC`). Filters: `range` (`5m`, `15m`, `1h`, `6h`, `24h`, `7d`, `custom`), `from`, `to`, `serviceId`, `levels` (CSV), `search`, `source`, `requestId`, `traceId`, `httpStatusCode`, `cursor`, `limit` (max `100`).
- `GET /summary` — Severity counts (`total`, `TRACE`..`FATAL`) and time-bucketed volume series (`date_bin` + `generate_series`) matching the active filters.
- `GET /:logId` — Single sanitized log record scoped to workspace/project/environment.

## Redaction Strategy & Limitations

Before persistence, queueing, or Socket.IO broadcast, `apps/api/src/lib/log-sanitizer.ts`:
- Redacts sensitive object keys case-insensitively (passwords, tokens, cookies, API keys, authorization, DSNs, private keys, card/SSN fields).
- Scrubs recognizable patterns inside messages, stack traces, and metadata strings (Bearer/Basic headers, JWTs, `tpk_` keys, `sk-`/`ghp_`/`AKIA` keys, PEM private keys, DB connection URLs, KV secrets, and email addresses).
- Caps metadata depth (`6`), keys (`50`), array items (`50`), string lengths, and total serialized bytes (`16 KB`).

**Limitations:** Pattern-based redaction cannot guarantee detection of arbitrary custom secret formats or encoded blobs (e.g., hex/base64 secrets without recognizable prefixes). Applications should still avoid logging sensitive data.

## Retention Policy

The existing hourly BullMQ retention scheduler in `apps/worker` deletes expired `log_entries` in bounded batches (`LOG_RETENTION_DAYS=7`, `LOG_CLEANUP_BATCH_SIZE=500`) using `ingested_at`, without affecting audit logs or monitoring history.
