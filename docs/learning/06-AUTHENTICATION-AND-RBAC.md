# 06 — Authentication, Sessions, RBAC & Workspace Isolation

## What It Is

TracePilot AI secures every protected endpoint with **four layered checks**:
1. **Authentication** — Who are you? (Short-lived JWT access token + rotating HttpOnly refresh cookie.)
2. **CSRF protection** — Did this cookie-backed request originate from our trusted client? (`x-tracepilot-csrf` header.)
3. **Workspace membership & RBAC** — Are you a member of *this* workspace with the required role (`ADMIN`, `DEVELOPER`, `VIEWER`) and permission?
4. **Tenant scoping** — Every SQL/Prisma query filters explicitly by `workspaceId` (and `projectId`/`environmentId`).

*(Documented in `docs/decisions/0007-auth-rbac-and-workspace-isolation.md`.)*

---

## Why This Project Needs Multi-Layer Defense

A bug in one layer (for example, someone guessing another team's `incidentId` UUID) **must never leak data**. Checking both RBAC *and* `WHERE workspace_id = $1` stops IDOR (Insecure Direct Object Reference) bugs cold.

---

## Lifecycle #1 — User Registration, Verification & Login

```mermaid
sequenceDiagram
  participant U as User Browser
  participant API as Express API
  participant DB as PostgreSQL
  participant W as BullMQ Worker
  participant M as Mailpit (:8025)

  U->>API: POST /api/v1/auth/register { fullName, email, password }
  API->>DB: Transaction: hash password (bcrypt >= 12) + create user + personal workspace + SHA-256 token + email_deliveries (PENDING)
  W->>DB: Poll / receive BullMQ email job
  W->>M: Send verification email via SMTP :1025
  U->>API: POST /api/v1/auth/verify-email { token }
  API->>DB: Verify SHA-256(token) not expired/used, mark user verified
  U->>API: POST /api/v1/auth/login (with x-tracepilot-csrf header)
  API->>DB: Verify password, create session + hashed rotating refresh token
  API-->>U: 200 { accessToken, user } + Set-Cookie (HttpOnly refresh + CSRF)
```

---

## Actual Code Excerpt: Route-Level RBAC Enforcement

From [apps/api/src/modules/assistant/assistant.routes.ts](file:///D:/TracePilot%20AI/apps/api/src/modules/assistant/assistant.routes.ts#L21-L40):

```ts
  const envBase = '/:workspaceId/projects/:projectId/environments/:environmentId/assistant';

  router.get(
    `${envBase}/conversations`,
    ...wsGuard,
    validateParams(assistantEnvironmentParamsSchema),
    requirePermission(PERMISSIONS.AI_INVESTIGATION_READ),
    validateQuery(listConversationsQuerySchema),
    controller.listConversations,
  );

  router.post(
    `${envBase}/conversations`,
    ...wsGuard,
    validateParams(assistantEnvironmentParamsSchema),
    requirePermission(PERMISSIONS.AI_INVESTIGATION_CREATE),
    validateBody(createConversationBodySchema),
    controller.createConversation,
  );
```

**Explanation:** `wsGuard` verifies the JWT and attaches the caller's role in `req.workspaceAccess`. `requirePermission(...)` checks our permission matrix (`VIEWER` can read, `DEVELOPER` can create/investigate, `ADMIN` can manage members/settings/keys). Notice **URL params are validated with Zod before reaching the controller**.

---

## Machine Ingestion API Keys (`X-TracePilot-Key`)

External services cannot log in with browser cookies. They use scoped **ingestion credentials** (`logs:write`, `metrics:write`, or both):
- Stored **hashed** in `ingestion_credentials` (never plaintext!).
- Returned **only once** at creation/rotation.
- Verified with scoped permissions (`metrics:write`-only keys get **`403`** on `/api/v1/ingest/logs`).

---

## Refresh Token Rotation & Replay Detection

- Each refresh creates a new opaque refresh token, hashes it, and links it to the session family.
- If an already-used (rotated) refresh token is replayed, **the entire token family is revoked** to cut off stolen cookies immediately.

---

## What Happens When Security Checks Fail?

- Missing/invalid CSRF header on login/refresh → **`403 Missing or invalid CSRF protection header.`** (Verified live during Phase 15 acceptance testing!)
- Invalid/expired JWT → **`401 Unauthorized`**
- Valid JWT, wrong workspace or insufficient role → **`403`/`404`** without leaking whether another workspace's resource exists.

---

## Common Mistakes

1. **Storing refresh tokens or API keys in plaintext** in PostgreSQL (one DB dump exposes every user/service).
2. **Checking only `req.auth` (authentication) without `requirePermission` (authorization).**
3. **Trusting `workspaceId` sent in JSON body instead of the authenticated route/session context** (especially dangerous with LLMs and MCP!).

---

## Practical Exercises

1. Inspect `apps/api/src/authorization/role-permissions.ts` and list what a `VIEWER` can vs. cannot do.
2. Run `npm run test:auth` and `npm run test:rbac` (with PostgreSQL/Redis running) and read one assertion for refresh token replay detection.
3. Try creating a `metrics:write`-only credential and posting to `/api/v1/ingest/logs` — confirm it returns `403`.

---

## Interview Questions & Answers

- **Beginner:** *What is the difference between authentication and authorization?*  
  **Answer:** Authentication proves *who* the caller is (JWT/password/API key). Authorization decides *what* that identity is allowed to access (RBAC + workspace isolation).
- **Intermediate:** *Why store password-reset and email-verification tokens as SHA-256 hashes?*  
  **Answer:** Even with read access to the database, an attacker cannot hijack accounts by reading raw single-use tokens.
- **Advanced:** *How does refresh-token rotation with reuse detection mitigate token theft?*  
  **Answer:** Because each refresh invalidates the previous token, an attacker replaying a stolen old token triggers family revocation, terminating both the attacker's and victim's compromised session chain immediately.
