# Email Verification Flow Architecture (Phase 2D)

This document describes TracePilot AI's transactional outbox email verification architecture, single-use token lifecycle, local Mailpit SMTP delivery, and future SPA fragment-link integration contract.

---

## 1. Design Principles

1. **Zero Raw Tokens in Persistence or Queues:** The API never generates verification tokens and never places raw tokens or recipient emails in PostgreSQL, BullMQ, or Redis job payloads.
2. **Transactional Outbox Durability:** Delivery metadata rows (`email_deliveries`) are inserted inside the same PostgreSQL transaction as user registration (or resend). A BullMQ enqueue failure never rolls back registration; the worker's periodic outbox sweeper re-enqueues pending rows.
3. **Scanner-Safe Confirmation (`POST`-only + `#token=`):** Verification links use URL fragments (`http://127.0.0.1:5174/verify-email#token=...`) so tokens are never sent to HTTP servers in request paths or `Referer` headers. Confirmation happens strictly via `POST /api/v1/auth/verify-email` so email security scanners performing `GET` previews cannot consume tokens.
4. **Anti-Enumeration:** Both `POST /api/v1/auth/register` and `POST /api/v1/auth/resend-verification` return generic `HTTP 202` responses regardless of whether the email exists, is already verified, or is ineligible.
5. **Latest Request Authoritative:** Creating or processing a newer `VERIFY_EMAIL` delivery cancels older `PENDING` requests and marks prior unconsumed tokens consumed.

---

## 2. Registration + Automatic Verification Email Flow

```mermaid
sequenceDiagram
  autonumber
  participant C as Client / SPA
  participant API as Express API
  participant DB as PostgreSQL (tracepilot_dev)
  participant Q as BullMQ (Redis)
  participant W as Background Worker
  participant SMTP as Mailpit (127.0.0.1:1025)

  C->>API: POST /api/v1/auth/register
  API->>API: Validate (Zod) + Rate Limit + Hash Password (Argon2id)
  API->>DB: BEGIN tx
  API->>DB: Insert user + workspace + ADMIN member + audit logs
  API->>DB: Insert email_deliveries (type=VERIFY_EMAIL, status=PENDING)
  API->>DB: COMMIT tx
  API--)Q: Enqueue { deliveryId, type, correlationId } (best-effort)
  API-->>C: 202 Accepted (generic acknowledgement)

  Note over W,DB: If Redis enqueue failed, worker outbox sweeper<br/>re-enqueues PENDING rows older than 3s.

  Q->>W: Deliver job { deliveryId, type, correlationId }
  W->>DB: BEGIN tx + SELECT email_deliveries ... FOR UPDATE OF d
  W->>DB: Verify ACTIVE & unverified; cancel older pending rows & tokens
  W->>W: Generate 32-byte base64url raw token (in memory only)
  W->>DB: Insert SHA-256 token_hash into email_verification_tokens
  W->>DB: COMMIT tx
  W->>SMTP: Send HTML + plain-text email (/verify-email#token=...)
  alt SMTP send succeeds
    W->>DB: Mark email_deliveries SENT (attempts + 1, sent_at)
  else SMTP send fails
    W->>DB: Invalidate unsent token_hash + log EMAIL_DELIVERY_FAILED
    W->>Q: Throw sanitized error for exponential backoff retry
  end
```

---

## 3. Token Confirmation Flow (`POST /api/v1/auth/verify-email`)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client / SPA
  participant API as Express API
  participant DB as PostgreSQL

  Note over C: SPA reads window.location.hash (#token=...)<br/>and strips hash from history before POST.
  C->>API: POST /api/v1/auth/verify-email { token }
  API->>API: IP Rate Limit (20 / 900s) + Zod validate
  API->>API: Compute SHA-256 digest of token
  API->>DB: BEGIN tx
  API->>DB: SELECT email_verification_tokens JOIN users FOR UPDATE OF evt, u
  alt Token missing, consumed, expired, or user not ACTIVE
    API->>DB: COMMIT (no changes)
    API-->>C: 400 INVALID_OR_EXPIRED_TOKEN
  else Token valid & user ACTIVE
    API->>DB: Mark all unconsumed verification tokens consumed_at = now()
    API->>DB: Cancel pending VERIFY_EMAIL outbox deliveries
    API->>DB: Set users.email_verified_at = now() (if null)
    API->>DB: Insert audit_logs (AUTH_EMAIL_VERIFIED)
    API->>DB: COMMIT tx
    API-->>C: 200 OK ("Email verified successfully.")
  end
```

> **Note:** Email verification does **not** automatically issue a JWT or create a session. Users sign in separately via `POST /api/v1/auth/login`.

---

## 4. Resend Verification Protection (`POST /api/v1/auth/resend-verification`)

- **Redis rate limits (fail-closed `503`):**
  - Per IP: `10` requests / `900s` (`AUTH_EMAIL_RESEND_IP_MAX`)
  - Per hashed account identifier: `3` requests / `900s` (`AUTH_EMAIL_RESEND_ACCOUNT_MAX`)
  - Cooldown per hashed account: `60s` (`AUTH_EMAIL_RESEND_COOLDOWN_SEC`)
- Raw email addresses are never stored in Redis keys.
- Only `ACTIVE` accounts with `emailVerifiedAt === null` receive a new `email_deliveries` row and `AUTH_VERIFICATION_RESENT` audit event.
- Unknown, already-verified, suspended, or deactivated accounts receive the exact same `HTTP 202` response.

---

## 5. Failure Handling & Outbox Guarantees

| Failure Mode | System Behavior |
| --- | --- |
| Redis unavailable during register/resend enqueue | DB commit succeeds; enqueue error is swallowed and logged; worker outbox sweeper polls `email_deliveries` (`status = 'PENDING'`, `expires_at > now()`, age `>= 3s`) every `EMAIL_OUTBOX_POLL_INTERVAL_MS` (`5000ms`) and re-enqueues using deterministic `jobId: email-${deliveryId}`. |
| Mailpit / SMTP temporarily down | Worker invalidates the unsent `token_hash` created for that attempt, increments `attempts`, records `EMAIL_DELIVERY_FAILED`, sanitizes error text (stripping `token=...`), and retries with exponential backoff (`EMAIL_JOB_ATTEMPTS=4`, `EMAIL_RETRY_DELAY_MS=1000`). On final failure, `email_deliveries.status` becomes `FAILED`. |
| Duplicate job delivery | `prepareDelivery` locks `email_deliveries FOR UPDATE OF d`; if status is no longer `PENDING` (`SENT`/`FAILED`/`CANCELLED`), the job exits cleanly as an idempotent skip. |
| Concurrent verification calls | `FOR UPDATE OF evt, u` serializes transactions; the first request sets `consumed_at` and returns `200`, while the second observes `consumed_at IS NOT NULL` and returns `400 INVALID_OR_EXPIRED_TOKEN`. |
| Link preview / scanner `GET` request | No `GET /api/v1/auth/verify-email` route exists; tokens are only consumed by `POST`. |

---

## 6. Future Frontend Integration Contract

1. Route `/verify-email` in `apps/web` parses `token` from `window.location.hash` (`#token=...`).
2. Immediately clear the fragment with `window.history.replaceState(null, '', '/verify-email')` so the token does not remain in browser history.
3. Require explicit user action (or controlled client-side submission) calling `POST /api/v1/auth/verify-email` with `{ token }`.
4. Render clear success, expired/invalid (`400`), and rate-limited (`429`) states, plus a link to resend verification or return to sign-in.

---

## 7. Security Boundaries & Audit Events

- **Audited Actions:** `AUTH_EMAIL_VERIFICATION_REQUESTED`, `AUTH_EMAIL_VERIFIED`, `AUTH_VERIFICATION_RESENT`, `EMAIL_DELIVERY_FAILED`.
- **Pino Redaction:** `body.token` and `*.token` are redacted from structured API logs; worker error sanitizer strips `token=...` fragments before persisting `last_error` or logging.
- **No External SMTP:** Local development uses Mailpit (`127.0.0.1:1025`, Web UI `http://127.0.0.1:8025`) with zero cloud email credentials.
