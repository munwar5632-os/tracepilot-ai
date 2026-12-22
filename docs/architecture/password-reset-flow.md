# Password Reset Flow Architecture (Phase 2D)

This document details TracePilot AI's account-recovery workflow, transactional outbox delivery, PostgreSQL concurrency locking against concurrent logins/resets, complete session revocation, and password-changed notification.

---

## 1. Security Guarantees

1. **Zero Account Enumeration:** `POST /api/v1/auth/forgot-password` always returns `HTTP 202` with a generic message for syntactically valid requests, regardless of whether the email exists, is suspended, deactivated, unverified, or a non-login-capable seeded account (`!passwordHash.startsWith('$argon2id$')`).
2. **No Session Revocation on Request:** Requesting a password reset never changes the existing password and never revokes existing sessions.
3. **Never Reactivates Disabled Accounts:** Suspended, deactivated, or non-Argon2id demo accounts cannot receive reset tokens or reset their password.
4. **Atomic Reset & Total Session Revocation:** Consuming the reset token, updating `users.password_hash`, invalidating all other unconsumed reset tokens, revoking **every** session and refresh token, recording `AUTH_PASSWORD_RESET_COMPLETED`, and inserting a `PASSWORD_CHANGED` outbox row happen inside a single PostgreSQL transaction.
5. **Race-Condition Protection vs. Concurrent Login:** Both `executePasswordReset` (`FOR UPDATE OF prt, u`) and `createLoginSession` (conditional `UPDATE ... WHERE id = ... AND status = 'ACTIVE' AND password_hash = expectedPasswordHash`) coordinate via PostgreSQL so a login verifying an old password right before a reset commits **cannot** leave a surviving session.
6. **Fresh Login Required:** `POST /api/v1/auth/reset-password` clears the `tp_refresh` cookie and does **not** issue JWTs or establish a new session.

---

## 2. Forgot Password Flow (`POST /api/v1/auth/forgot-password`)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client / SPA
  participant API as Express API
  participant Redis as Redis (Rate Limit)
  participant DB as PostgreSQL
  participant Q as BullMQ
  participant W as Worker
  participant SMTP as Mailpit (127.0.0.1:1025)

  C->>API: POST /api/v1/auth/forgot-password { email }
  API->>Redis: Check IP limit (10/900s) & hashed account limit (3/900s)
  API->>API: Validate (Zod) + normalize email
  API->>DB: Lookup user by email_normalized
  alt User ACTIVE & login-capable ($argon2id$)
    API->>DB: BEGIN tx: cancel pending RESET_PASSWORD rows + insert new email_deliveries + audit AUTH_PASSWORD_RESET_REQUESTED
    API->>DB: COMMIT tx
    API--)Q: Enqueue { deliveryId, type=RESET_PASSWORD, correlationId }
  else Unknown / inactive / seeded account
    Note over API: Skip DB insert & email; keep response identical
  end
  API-->>C: 202 Accepted ("If the account is eligible, password reset instructions will be sent.")

  Q->>W: Process deliveryId
  W->>DB: FOR UPDATE OF d; cancel superseded rows & tokens; store SHA-256 token_hash
  W->>SMTP: Send HTML + plain-text email (/reset-password#token=...)
  W->>DB: Mark delivery SENT (or invalidate unsent token on failure & retry)
```

---

## 3. Password Reset & Session Revocation Flow (`POST /api/v1/auth/reset-password`)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client / SPA
  participant API as Express API
  participant DB as PostgreSQL
  participant Q as BullMQ
  participant W as Worker
  participant SMTP as Mailpit (127.0.0.1:1025)

  C->>API: POST /api/v1/auth/reset-password { token, newPassword }
  API->>API: IP Rate Limit (20/900s) + Zod password policy (15-128 chars)
  API->>API: SHA-256 hash submitted token
  API->>DB: Pre-check valid unconsumed token & eligible user
  alt Token invalid/expired/ineligible
    API-->>C: 400 INVALID_OR_EXPIRED_TOKEN
  end
  API->>API: Hash newPassword with Argon2id (outside DB tx)
  API->>DB: BEGIN tx
  API->>DB: SELECT password_reset_tokens JOIN users FOR UPDATE OF prt, u
  API->>DB: Re-check consumed_at IS NULL, expires_at > now(), ACTIVE, $argon2id$
  API->>DB: Mark ALL unconsumed password_reset_tokens consumed_at = now()
  API->>DB: Cancel pending RESET_PASSWORD outbox deliveries
  API->>DB: UPDATE users SET password_hash = newPasswordHash
  API->>DB: Revoke ALL active sessions (revocation_reason='password_reset') & refresh_tokens
  API->>DB: Insert audit_logs (AUTH_PASSWORD_RESET_COMPLETED, revokedSessionCount)
  API->>DB: Insert email_deliveries (type=PASSWORD_CHANGED, status=PENDING)
  API->>DB: COMMIT tx
  API--)Q: Enqueue { deliveryId, type=PASSWORD_CHANGED, correlationId }
  API-->>C: 200 OK + Set-Cookie clear tp_refresh

  Q->>W: Process PASSWORD_CHANGED notification (carries no token)
  W->>SMTP: Send security confirmation email
  W->>DB: Mark SENT + insert audit_logs (AUTH_PASSWORD_CHANGED_NOTIFICATION)
```

---

## 4. Concurrency Matrix

| Scenario | Protection Mechanism | Outcome |
| --- | --- | --- |
| Two simultaneous `reset-password` calls with the same token | `FOR UPDATE OF prt, u` row lock | Exactly one succeeds (`200`); the second sees `consumed_at IS NOT NULL` and returns `400 INVALID_OR_EXPIRED_TOKEN`. |
| Login with old password racing an active password reset | `executePasswordReset` locks `users FOR UPDATE`; `createLoginSession` conditionally updates `last_login_at` where `password_hash = expectedPasswordHash` | If reset commits first, login finds hash mismatch, aborts session creation, and returns `401`. If login commits first, reset immediately revokes the newly created session in the same transaction. |
| Refresh racing an active password reset | Existing `authenticate` & `refresh` query `sessions.revoked_at` inside PostgreSQL | Post-reset, every existing access token and refresh cookie returns `401`. |
| Multiple reset requests | `cancelPendingForUser` + worker `prepareDelivery` invalidation | Only the newest reset delivery and token remain valid. |

---

## 5. Token Lifetimes & Rate Limits

- **Reset token lifetime:** `15` minutes (`PASSWORD_RESET_TTL_MINUTES=15`, 32 random bytes `base64url`, SHA-256 digest only in PostgreSQL).
- **Password policy:** `15–128` characters (Argon2id `19456 KiB` RAM, `2` iterations, `1` parallelism; spaces & Unicode allowed).
- **Rate limits (Redis Lua, fail-closed `503`):**
  - `POST /forgot-password`: `10` req / IP / `900s`, `3` req / hashed account / `900s`.
  - `POST /reset-password`: `20` req / IP / `900s` (`AUTH_TOKEN_IP_MAX`).

---

## 6. Future Frontend Integration Contract

1. Route `/reset-password` extracts `token` from `window.location.hash` (`#token=...`) and strips it via `window.history.replaceState(null, '', '/reset-password')`.
2. Renders a new-password form validating the `15–128` character policy.
3. Submits `POST /api/v1/auth/reset-password` with `{ token, newPassword }`.
4. On `200 OK`, clears any in-memory access token and redirects the user to `/login` to authenticate with the new password.

---

## 7. Security Boundaries & Audit Events

- **Audited Actions:** `AUTH_PASSWORD_RESET_REQUESTED`, `AUTH_PASSWORD_RESET_COMPLETED`, `AUTH_PASSWORD_CHANGED_NOTIFICATION`, `EMAIL_DELIVERY_FAILED`.
- **Log Redaction:** `body.token`, `body.newPassword`, and `*.newPassword` are redacted in Pino structured logs.
- **No Raw Tokens in Outbox:** `PASSWORD_CHANGED` notifications carry no token at all; `RESET_PASSWORD` tokens exist only in worker memory while sending SMTP mail.
