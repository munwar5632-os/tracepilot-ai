# Frontend Authentication Architecture (Phase 3B)

This document details TracePilot AI's browser authentication lifecycle, in-memory access token storage, single-flight refresh synchronization, cross-tab coordination, `#token=` fragment handling, protected route guards, and real Playwright E2E test setup.

---

## 1. Security Model & Storage Rules

- **Access Token (JWT):** Stored **exclusively in memory** inside the non-persisted Zustand store (`apps/web/src/features/auth/store/auth.store.ts`). It is **never** written to `localStorage`, `sessionStorage`, `IndexedDB`, URLs, or persisted caches.
- **Refresh Token (Opaque):** Managed solely by the backend inside an `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth` cookie (`tp_refresh`). JavaScript never reads it.
- **CSRF Header:** All auth mutations send `credentials: 'include'` and `X-TracePilot-CSRF: 1`.
- **Host Consistency:** Local development standardizes on `http://127.0.0.1:5174` (web) and `http://127.0.0.1:4100` (API) so `SameSite=Lax` cookies scope cleanly.
- **UI Preferences:** `localStorage` (`tracepilot-ui-prefs`) persists only `theme` and `sidebarCollapsed`.

---

## 2. Authentication States & Startup Restoration

States tracked in `useAuthStore.status`:
`initializing` → `authenticated` | `verification-required` | `unauthenticated` | `temporarily-unavailable`

```mermaid
sequenceDiagram
  autonumber
  participant App as React App Startup
  participant RM as Refresh Manager (Web Lock)
  participant API as Express API (/api/v1)

  App->>RM: refreshAccessToken()
  RM->>API: POST /auth/refresh (HttpOnly cookie + X-TracePilot-CSRF: 1)
  alt HTTP 200 (Rotated)
    API-->>RM: { accessToken, expiresIn } + new cookie
    RM->>App: Store accessToken in memory only
    App->>API: GET /auth/me (Bearer accessToken)
    API-->>App: { user }
    Note over App: verified -> authenticated<br/>unverified -> verification-required
  else HTTP 401 / 403
    API-->>RM: Unauthorized
    App->>App: status = unauthenticated (redirect to /login)
  else Network Error / Timeout / 503
    API--xRM: Unavailable
    App->>App: status = temporarily-unavailable (show Retry UI)
  end
```

---

## 3. Single-Flight & Cross-Tab Refresh Coordination

Because the backend enforces strict refresh-token rotation and replay-family revocation, concurrent refresh requests using the same cookie would revoke the entire session.

```mermaid
sequenceDiagram
  autonumber
  participant T1 as Browser Tab 1
  participant T2 as Browser Tab 2
  participant Lock as Web Locks API
  participant API as Express API

  Note over T1,T2: Access token expires in memory on both tabs
  T1->>Lock: Request lock "tracepilot-auth-refresh"
  T2->>Lock: Request lock "tracepilot-auth-refresh" (waits)
  T1->>API: POST /auth/refresh (cookie #1)
  API-->>T1: 200 OK (token A + cookie #2 stored by browser)
  T1->>Lock: Release lock
  T2->>Lock: Acquires lock (browser cookie jar already has cookie #2)
  T2->>API: POST /auth/refresh (cookie #2)
  API-->>T2: 200 OK (token B + cookie #3)
  T2->>Lock: Release lock
```

- **Per-Tab Single Flight:** Multiple parallel `401` responses inside one tab share a single `inFlightPromise`.
- **Epoch Cancellation:** Every `clearSession()` / logout / account switch increments `sessionEpoch`. If an in-flight refresh finishes with an older epoch, its stale token is discarded (`outcome: 'aborted'`).
- **BroadcastChannel (`tracepilot-auth-events`):** Signals sibling tabs on `logout` and `account-changed` (no tokens are ever broadcast) so each tab clears its in-memory auth state and TanStack Query cache.
- **Safe Replay Policy:** Only idempotent requests (`GET`, `HEAD`) retry at most once after refresh. Non-idempotent mutations (`POST`, `PATCH`, `DELETE`) are **not** blindly replayed. `403` errors and public auth endpoints never trigger refresh.
- **Fallback:** When `navigator.locks` is unavailable, `refresh-manager.ts` falls back conservatively to per-tab single-flight refresh.

---

## 4. Email Verification & Password Reset (`#token=` Fragment Flow)

1. Both `/verify-email#token=...` and `/reset-password#token=...` read the token into temporary React component state on mount and immediately remove the fragment via `window.history.replaceState`.
2. `/verify-email` requires clicking **Confirm email address** (`POST /api/v1/auth/verify-email`) so automated email link scanners cannot consume the token on load.
3. `/reset-password` enforces the backend policy (`15–128` chars, spaces & Unicode allowed, never trimmed), clears all local auth state and caches on success, broadcasts `logout` to sibling tabs, and redirects to `/login?reset=success`.

---

## 5. Protected Route Guards

- `PublicOnlyRoute`: Wraps `/login`, `/register`, `/forgot-password` (redirects verified users to safe internal `?next=` or `/`, unverified users to `/check-email`).
- `ProtectedRoute`: Wraps `/settings/security` and the authenticated shell. Preserves safe relative `?next=` destinations and rejects external URLs (`//...`, `https://...`, `javascript:...`).
- `VerifiedEmailRoute`: Wraps `/` and verified-only business routes (redirects unverified accounts to `/check-email`).
- Public `/system-status` remains accessible even if authentication or databases are unavailable.

---

## 6. Real Playwright End-to-End Test Workflow

Run with:

```powershell
npm run test:e2e
```

[scripts/run-e2e.mjs](../../scripts/run-e2e.mjs) launches isolated `apps/api` (pointed to `tracepilot_test` on port `5434` with isolated Redis rate-limit prefix), `apps/worker` (connected to local Mailpit on `1025`), and `vite preview` (`5174`), then executes [tests/e2e/auth-lifecycle.spec.ts](../../tests/e2e/auth-lifecycle.spec.ts) using local Chrome/Edge without storing traces or videos. After the run, Mailpit test messages, Redis test keys, and the test user in `tracepilot_test` are removed automatically.
