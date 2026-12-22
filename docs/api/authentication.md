# Authentication, Email Verification & Session API (Phase 2D)

Base URL (local dev): `http://127.0.0.1:4100/api/v1`
Local Mailpit inbox (dev): `http://127.0.0.1:8025`
Architecture diagrams:
- [authentication-flow.md](../architecture/authentication-flow.md)
- [email-verification-flow.md](../architecture/email-verification-flow.md)
- [password-reset-flow.md](../architecture/password-reset-flow.md)

---

## 1. Endpoints Overview

| Method | Path | Auth | CSRF Header | Success | Purpose |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/auth/register` | Public | — | `202` | Register user + atomic personal workspace, `ADMIN` role & `VERIFY_EMAIL` outbox row |
| `POST` | `/auth/login` | Public | Required | `200` | Verify Argon2id credentials, create session, return JWT + `HttpOnly` refresh cookie |
| `POST` | `/auth/refresh` | `tp_refresh` cookie | Required | `200` | Rotate refresh token (PostgreSQL `FOR UPDATE`), return new JWT + cookie |
| `POST` | `/auth/logout` | `tp_refresh` cookie | Required | `200` | Idempotently revoke current session (works with expired access token) |
| `POST` | `/auth/logout-all` | Bearer JWT | Required | `200` | Revoke all active sessions for current user |
| `GET` | `/auth/me` | Bearer JWT | — | `200` | Return current user from PostgreSQL |
| `GET` | `/auth/sessions` | Bearer JWT | — | `200` | List active sessions for current user (omits IP/raw UA) |
| `DELETE` | `/auth/sessions/:sessionId` | Bearer JWT | Required | `200` | Revoke one owned session (`404` if missing or owned by another user) |
| `POST` | `/auth/verify-email` | Public | — | `200` | Consume single-use verification token (`POST`-only; scanner-safe) |
| `POST` | `/auth/resend-verification` | Public | — | `202` | Queue new verification email if account is eligible (generic `202`) |
| `POST` | `/auth/forgot-password` | Public | — | `202` | Queue password reset email if account is eligible (generic `202`) |
| `POST` | `/auth/reset-password` | Public | — | `200` | Reset password, revoke all sessions/refresh tokens, clear cookie & queue notification |

---

## 2. Security Rules & Required Headers

### CSRF Protection (`X-TracePilot-CSRF: 1`)
Cookie-dependent and state-changing auth routes (`login`, `refresh`, `logout`, `logout-all`, `DELETE /sessions/:sessionId`) require:
1. Header `X-TracePilot-CSRF: 1` (configurable via `CSRF_HEADER_NAME`).
2. If an `Origin` header is present, it must exactly match an entry in `CORS_ORIGINS` (e.g., `http://127.0.0.1:5174` or `http://localhost:5174`). Wildcard origins with credentials are disallowed.

### Access Token Usage (`Authorization: Bearer <accessToken>`)
- HS256 JWT (`jose@6.3.1`), TTL `JWT_ACCESS_TTL_SECONDS` (`900s` default).
- Claims: `sub`, `sid`, `jti`, `iat`, `exp`, `iss`, `aud`, `tokenUse: "access"`.
- Verified against explicit `HS256` allowlist, issuer, audience, expiration, live `sessions` row, and `users.status === 'ACTIVE'`.
- URL query parameter tokens are **rejected**.

### Refresh Token Cookie (`tp_refresh`)
- 32 random bytes, `base64url` encoded; **SHA-256 hex digest only** stored in `refresh_tokens`.
- Delivered **only** via `Set-Cookie` (`HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Secure=true` enforced in production and when `SameSite=None`).
- Never returned in JSON responses or logged.
- `Cache-Control: no-store` and `Pragma: no-cache` set on all auth responses.

### Rate Limits (Redis Atomic Lua Counters — Fail-Closed `503`)
- `register`: `5` req / IP / `900s`
- `login`: `20` req / IP / `900s` & `5` failed attempts / hashed account / `900s`
- `refresh` / `logout`: `30` req / IP / `900s`
- `me` / `sessions` / `logout-all`: `60` req / IP / `900s`
- `verify-email` / `reset-password`: `20` req / IP / `900s` (`AUTH_TOKEN_IP_MAX`)
- `resend-verification`: `10` req / IP / `900s`, `3` req / hashed account / `900s`, `60s` cooldown / hashed account
- `forgot-password`: `10` req / IP / `900s`, `3` req / hashed account / `900s`

---

## 3. Password Policy (Argon2id)
- `argon2@0.45.3`, OWASP minimums enforced (`19456 KiB` RAM, `2` iterations, `1` parallelism).
- Registration requires `15–128` characters (spaces & Unicode allowed; never trimmed, lowercased, or truncated).

---

## 4. Sanitized Response Examples

### `POST /api/v1/auth/login` (`200 OK`)
```json
{
  "success": true,
  "message": "Login successful.",
  "data": {
    "user": {
      "id": "uuid",
      "fullName": "Example User",
      "email": "user@example.com",
      "emailVerified": false
    },
    "accessToken": "<redacted>",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "authenticatedSession": true
  },
  "requestId": "correlation-id"
}
```

### `GET /api/v1/auth/me` (`200 OK`)
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "uuid",
      "fullName": "Example User",
      "email": "user@example.com",
      "emailVerified": false,
      "status": "ACTIVE",
      "createdAt": "2026-12-19T17:06:50.154Z"
    }
  },
  "requestId": "correlation-id"
}
```

### `GET /api/v1/auth/sessions` (`200 OK`)
```json
{
  "success": true,
  "data": {
    "sessions": [
      {
        "id": "uuid",
        "deviceName": "Chrome Browser",
        "createdAt": "2026-12-19T17:06:50.362Z",
        "lastActivityAt": "2026-12-19T17:06:50.470Z",
        "expiresAt": "2026-12-26T17:06:50.353Z",
        "isCurrent": true
      }
    ]
  },
  "requestId": "correlation-id"
}
```

---

## 5. Windows PowerShell Full Lifecycle Example

```powershell
$base = "http://127.0.0.1:4100/api/v1/auth"
$pass = Read-Host -Prompt "Enter test passphrase (>=15 chars)"
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$csrfHeaders = @{ "X-TracePilot-CSRF" = "1"; "Origin" = "http://127.0.0.1:5174" }

# 1. Register
$regBody = @{ fullName = "Dev User"; email = "dev@example.com"; password = $pass } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$base/register" -ContentType "application/json" -Body $regBody

# 2. Login (stores HttpOnly cookie in $session)
$loginBody = @{ email = "dev@example.com"; password = $pass } | ConvertTo-Json
$login = Invoke-RestMethod -Method Post -Uri "$base/login" -ContentType "application/json" -Headers $csrfHeaders -WebSession $session -Body $loginBody
$authHeaders = @{ Authorization = "Bearer $($login.data.accessToken)" }

# 3. Get current user & active sessions
Invoke-RestMethod -Uri "$base/me" -Headers $authHeaders
Invoke-RestMethod -Uri "$base/sessions" -Headers $authHeaders

# 4. Rotate refresh token
$ref = Invoke-RestMethod -Method Post -Uri "$base/refresh" -Headers $csrfHeaders -WebSession $session

# 5. Logout current device
Invoke-RestMethod -Method Post -Uri "$base/logout" -Headers $csrfHeaders -WebSession $session
```

---

## 6. Phase 2D — Email Verification & Password Reset

### Response Examples
- `POST /api/v1/auth/verify-email` (`200 OK`): `{ "success": true, "message": "Email verified successfully.", "requestId": "..." }`
- `POST /api/v1/auth/verify-email` / `reset-password` invalid or expired (`400 Bad Request`): `{ "success": false, "error": { "code": "INVALID_OR_EXPIRED_TOKEN", "message": "..." }, "requestId": "..." }`
- `POST /api/v1/auth/resend-verification` (`202 Accepted`): generic acknowledgement regardless of account state
- `POST /api/v1/auth/forgot-password` (`202 Accepted`): `{ "success": true, "message": "If the account is eligible, password reset instructions will be sent.", "requestId": "..." }`
- `POST /api/v1/auth/reset-password` (`200 OK`): `{ "success": true, "message": "Password reset successfully. Please sign in with your new password.", "requestId": "..." }` (clears `tp_refresh` cookie; revokes all sessions)

### Fragment-Link Contract (Scanner-Safe)
Email templates link to:
- `http://127.0.0.1:5174/verify-email#token=<base64url>`
- `http://127.0.0.1:5174/reset-password#token=<base64url>`

Tokens sit in the URL fragment (`#token=...`) so they are never sent to HTTP servers or leaked in `Referer` headers. No `GET` consumption routes exist; confirmation happens strictly via `POST`.

### Windows PowerShell Verification Snippet
```powershell
$base = "http://127.0.0.1:4100/api/v1/auth"
$token = Read-Host -Prompt "Paste token extracted from Mailpit (http://127.0.0.1:8025)"

# Verify email (POST-only)
Invoke-RestMethod -Method Post -Uri "$base/verify-email" -ContentType "application/json" -Body (@{ token = $token } | ConvertTo-Json)

# Request password reset (generic 202)
Invoke-RestMethod -Method Post -Uri "$base/forgot-password" -ContentType "application/json" -Body (@{ email = "dev@example.com" } | ConvertTo-Json)

# Complete password reset (revokes all active sessions)
$resetToken = Read-Host -Prompt "Paste reset token from Mailpit"
$newPass = Read-Host -Prompt "Enter new passphrase (>=15 chars)"
Invoke-RestMethod -Method Post -Uri "$base/reset-password" -ContentType "application/json" -Body (@{ token = $resetToken; newPassword = $newPass } | ConvertTo-Json)
```

---

## 7. Future Frontend Integration Notes
- Store `accessToken` in **React memory only** (never `localStorage` or `sessionStorage`).
- Always send `credentials: 'include'` and `X-TracePilot-CSRF: 1` on auth mutations.
- Use a **single-flight refresh promise** so concurrent `401` responses share one `/auth/refresh` call and do not trigger reuse revocation.
- On `/verify-email` and `/reset-password`, read `token` from `window.location.hash` and immediately clear the hash with `window.history.replaceState` before calling the `POST` endpoint.
- Unverified users (`emailVerified: false`) can establish sessions during local dev; future sensitive routes will enforce `requireVerifiedEmail`.
