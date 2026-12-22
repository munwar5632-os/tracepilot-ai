# Authentication & Session Lifecycle Architecture

This document defines the Phase 2C authentication architecture for TracePilot AI, covering short-lived JWT access tokens, opaque database-backed rotating refresh tokens, PostgreSQL-serialized replay detection, CSRF protections, and multi-device session management.

---

## 1. Token & Cookie Design

| Artifact | Format | Default TTL | Storage / Transport |
| --- | --- | --- | --- |
| **Access Token** | HS256 JWT (`jose` `6.3.1`) | `900s` (15m) | Returned in JSON; **frontend memory only** (never `localStorage`) |
| **Refresh Token** | 32-byte random `base64url` opaque string | `604800s` (7d) | **SHA-256 hex digest only** in PostgreSQL; raw token in `HttpOnly` cookie |
| **Session** | UUID record in `sessions` | `604800s` (7d absolute) | Authoritative server-side revocation & activity state |

**Refresh Cookie Attributes (`apps/api/src/lib/auth-cookies.ts`):**
- `HttpOnly`: always `true`
- `Secure`: `COOKIE_SECURE` (validated **mandatory `true`** when `NODE_ENV=production` or `COOKIE_SAME_SITE=none`)
- `SameSite`: `lax` by default
- `Path`: `/api/v1/auth`
- `Domain`: omitted (host-only cookie)
- Clearing helper reuses the exact same base attributes.
- All `/api/v1/auth/*` responses set `Cache-Control: no-store` and `Pragma: no-cache`.

---

## 2. Login Flow (Atomic Session Creation)

```mermaid
sequenceDiagram
    participant C as Client (SPA)
    participant API as Express API
    participant RL as Redis Rate Limiter
    participant DB as PostgreSQL

    C->>API: POST /api/v1/auth/login (X-TracePilot-CSRF: 1)
    API->>API: CSRF + Origin + Zod validation
    API->>RL: Check IP & hashed account failure limit
    API->>DB: Load user by email_normalized
    API->>API: Argon2id verify (or dummy hash if missing)
    API->>API: Sign HS256 JWT (sub, sid, jti, tokenUse="access")
    API->>DB: BEGIN TX (insert session + refresh hash + update lastLoginAt + audits)
    DB-->>API: COMMIT
    API-->>C: 200 OK (accessToken in JSON + HttpOnly tp_refresh cookie)
```

---

## 3. Access Token Validation (`authenticate` Middleware)

```mermaid
sequenceDiagram
    participant C as Client (SPA)
    participant MW as authenticate Middleware
    participant DB as PostgreSQL
    participant H as Protected Handler

    C->>MW: Request with Authorization: Bearer <jwt>
    MW->>MW: Verify HS256 signature, iss, aud, exp, sub, sid, jti, tokenUse="access"
    MW->>DB: SELECT session + user status by sid
    alt Valid active session & ACTIVE user
        MW->>H: Attach req.auth { userId, sessionId, tokenJti, emailVerified }
        H-->>C: 200 OK
    else Revoked, expired, suspended, or mismatch
        MW-->>C: 401 UNAUTHORIZED
    end
```

---

## 4. Refresh Token Rotation & Replay Detection (`FOR UPDATE`)

```mermaid
sequenceDiagram
    participant C as Client
    participant API as Express API
    participant DB as PostgreSQL

    C->>API: POST /api/v1/auth/refresh (Cookie + X-TracePilot-CSRF: 1)
    API->>DB: BEGIN TX
    API->>DB: SELECT rt, s, u WHERE token_hash = $1 FOR UPDATE OF rt, s
    alt Token unused & session/user active
        API->>DB: INSERT replacement refresh_token (cap at session.expires_at)
        API->>DB: UPDATE old token (used_at, replaced_by_token_id)
        API->>DB: UPDATE session.last_activity_at + INSERT AUTH_TOKEN_REFRESHED
        DB-->>API: COMMIT
        API-->>C: 200 OK (new accessToken + replacement HttpOnly cookie)
    else Token already consumed (REUSE / REPLAY)
        API->>DB: Revoke entire family_id + session + INSERT AUTH_REFRESH_REUSE_DETECTED
        DB-->>API: COMMIT (returns outcome="reused", does NOT throw!)
        API-->>C: 401 UNAUTHORIZED + Clear cookie
    else Missing, expired, revoked, or inactive user
        DB-->>API: COMMIT / END
        API-->>C: 401 UNAUTHORIZED + Clear cookie
    end
```

### Concurrency Guarantee & Frontend Single-Flight Requirement
- PostgreSQL `FOR UPDATE OF rt, s` serializes concurrent refreshes on the exact same token row.
- Two simultaneous refresh calls **cannot** produce two valid token branches. The winner rotates; the loser sees `used_at IS NOT NULL`, treats it as replay, and revokes the family.
- **Future Frontend (`apps/web`):** Must implement a **single-flight refresh promise** (one shared in-flight `/auth/refresh` request queued across concurrent 401 responses) so parallel API calls do not accidentally trigger reuse revocation.

---

## 5. Logout & Multi-Device Session Management

```mermaid
flowchart LR
    Logout["POST /logout (cookie + CSRF)"] --> RevokeOne["Revoke matching session & tokens"]
    RevokeOne --> PreserveOthers["Other device sessions stay active"]
    LogoutAll["POST /logout-all (Bearer + CSRF)"] --> RevokeAll["Revoke ALL sessions for req.auth.userId"]
    RevokeAll --> OtherUsersSafe["Other users unaffected"]
    RevokeById["DELETE /sessions/:id (Bearer + CSRF)"] --> Scoped["WHERE id = :id AND user_id = req.auth.userId"]
    Scoped --> NotFound["404 if missing or owned by another user"]
```

- `POST /api/v1/auth/logout` works **even when the access token has expired**, authenticating ownership via the `HttpOnly` refresh cookie only, and is safe to repeat idempotently.
- **CSRF Defense-in-Depth:** All state-changing auth routes (`login`, `refresh`, `logout`, `logout-all`, `DELETE /sessions/:sessionId`) enforce both exact `Origin` allowlisting (when present) and the custom header `X-TracePilot-CSRF: 1`.
- **Unverified Email Policy:** During local development, unverified accounts may open limited sessions (`emailVerified: false`). Sensitive business actions in later phases will apply the reusable `requireVerifiedEmail` guard from `apps/api/src/middleware/authenticate.ts`.
