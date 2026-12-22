# AGENTS.md — TracePilot AI Engineering Guide

> **Authoritative Engineering Reference.** All human contributors and AI coding agents MUST follow this document across every phase of TracePilot AI. If another file conflicts with `AGENTS.md`, `AGENTS.md` takes precedence unless superseded by a newer accepted ADR in `docs/decisions/`.

---

## 1. Mission & Non-Negotiable Constraints

- **Product:** TracePilot AI — local-first, AI-powered application monitoring, observability, and incident investigation platform.
- **Zero Mandatory Paid Services:** Core monitoring, AI investigation, embeddings, email testing, and metrics MUST run locally without paid APIs or mandatory cloud accounts.
- **Hardware Envelope:** Target workstation is **Windows 11, 16 GB RAM, NVIDIA RTX 2050 (4 GB VRAM)** with **Ollama (`qwen3:4b`)**.
  - Default embeddings (`sentence-transformers/all-MiniLM-L6-v2`) to **CPU** (`EMBEDDING_DEVICE=cpu`) to avoid evicting the LLM from the 4 GB VRAM budget.
  - Keep Docker Compose core services lightweight; place heavy/optional components behind named Compose profiles (`ai`, `observability`, `mail`, `demo`).
- **AI Is Optional:** Core monitoring (health checks, logs, metrics, incident detection, notifications, UI) MUST stay fully operational when `apps/ai-service` or `ollama` is unavailable.
- **Workspace Boundary:** Never modify files outside the repository root (`D:\TracePilot AI`). Never create a nested `tracepilot-ai/` folder inside the root. Preserve existing user files.
- **Git Discipline:** Never automatically push to GitHub or remote repositories. Suggest a clear Conventional Commit message at the end of each phase.

---

## 2. Monorepo & Architecture Rules

### 2.1 Top-Level Architecture
- **Modular monorepo** using **npm workspaces** for JS/TS (`apps/web`, `apps/api`, `apps/worker`, `packages/shared-types`, `packages/validation`) and an **isolated `uv`-managed Python 3.12 environment** in `apps/ai-service`.
- **Avoid premature microservices.** Start with:
  1. `apps/web` — React + Vite SPA.
  2. `apps/api` — Feature-modular Express.js API + Socket.IO server.
  3. `apps/worker` — BullMQ background job processor (shares core modules/Prisma schema with `api` via clean internal boundaries, avoids duplicating business logic).
  4. `apps/ai-service` — FastAPI + LangGraph + MCP + RAG service.

### 2.2 Backend Feature-Based Modular Structure (`apps/api/src/modules/<feature>/`)
Every backend feature module follows strict separation of concerns:

```text
modules/<feature>/
├── <feature>.routes.ts        # Express Router, auth/RBAC/rate-limit middleware wiring
├── <feature>.controller.ts    # HTTP parsing, response formatting, status codes ONLY
├── <feature>.service.ts       # Business rules, transactions, orchestration, domain errors
├── <feature>.repository.ts    # Prisma / SQL queries ONLY (always scoped by projectId/workspace)
├── <feature>.validation.ts    # Zod request/params/query schemas (reusing @tracepilot/validation)
├── <feature>.types.ts         # Feature-local types (re-export shared DTOs from @tracepilot/shared-types)
└── <feature>.test.ts          # Unit & integration tests
```

- **Controllers** MUST NOT contain SQL/Prisma queries or complex business logic.
- **Services** MUST NOT depend on Express `req`/`res` objects.
- **Repositories** MUST enforce tenant/project scoping on every query (`where: { projectId, ... }`).
- **Centralized Infrastructure** lives in `apps/api/src/core/` (config validation, logger, db client, redis client, error classes, error middleware, request-id middleware, rate limiters, security headers, graceful shutdown).
- **Workers** (`apps/worker`) MUST be idempotent, respect timeouts, use bounded exponential backoff retries, support dead-letter inspection, and shut down gracefully on `SIGINT`/`SIGTERM`.
- **AI Service** (`apps/ai-service`) MUST communicate with `apps/api` only via authenticated internal REST/MCP endpoints — NEVER directly mutate PostgreSQL operational tables (only read/write AI-owned tables or call internal API endpoints).

### 2.3 Cross-Language Contracts
- **JS/TS:** Single source of truth for DTOs/enums in `packages/shared-types` and Zod schemas in `packages/validation`.
- **Python AI Service:** Mirror request/response schemas in Pydantic v2 models under `apps/ai-service/src/schemas/`, documented and kept strictly aligned with [docs/api/api-contracts.md](docs/api/api-contracts.md).

### 2.4 Demo Data Separation
- Demo/simulation targets live strictly in `examples/demo-service/`.
- Any seeded or demo record MUST be explicitly tagged (`isDemo: true` or dedicated `demo` environment/project) so demo data is never confused with real monitoring telemetry.

---

## 3. Coding Standards

### 3.1 TypeScript & Node.js
- **TypeScript `strict: true`** across all workspaces (`noImplicitAny`, `strictNullChecks`, `noUncheckedIndexedAccess` where practical).
- **No `any`** unless strictly unavoidable with an inline justification comment.
- Validate all external inputs (HTTP body, query, params, env vars, WebSocket payloads, job payloads) with **Zod** before use.
- Use **Pino** structured JSON logging with `correlationId` / `requestId` context. **Never use `console.log` in production code.**
- Export a single centralized typed `env` object parsed at startup; fail fast on invalid or missing required config.
- Use explicit custom error classes (`AppError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `ValidationError`, `RateLimitError`, `ExternalServiceError`) mapped in one global Express error handler.
- Prefer async/await with proper error propagation (no unhandled promise rejections).
- Use `camelCase` for variables/functions, `PascalCase` for types/classes/React components, `kebab-case` for filenames (with `.routes.ts`, `.service.ts`, etc.), `SCREAMING_SNAKE_CASE` for constants and env vars.

### 3.2 Frontend (`apps/web`)
- Functional React components with TypeScript props interfaces.
- Server state via **TanStack Query**; minimal client UI state via **Zustand** (theme, sidebar, transient filters). Do not duplicate server cache in Zustand.
- Forms via **React Hook Form** + **Zod** resolver.
- Always implement **loading skeletons**, **empty states**, **error states**, and **toast notifications** for async views.
- Enforce accessibility: semantic HTML, keyboard navigation, focus states, ARIA labels, WCAG AA contrast in both dark and light themes.
- Respect `prefers-reduced-motion` for animations.

### 3.3 Python (`apps/ai-service`)
- **Python 3.12** managed exclusively via **`uv`** (`pyproject.toml` + `uv.lock`). Note: host PATH may contain a newer Python (e.g., 3.14); always pin `requires-python = ">=3.12,<3.13"` or use `uv python pin 3.12` for ML dependency compatibility.
- Strict type annotations + **Pydantic v2** for all I/O boundaries and LangGraph state schemas.
- Async FastAPI endpoints with explicit timeouts on Ollama and HTTP/MCP calls.
- Format/lint with **Ruff**; tests with **Pytest** (+ `pytest-asyncio`).
- Use structured logging compatible with correlation IDs and secret redaction.

### 3.4 Database & Prisma
- Use **PostgreSQL** with **`pgvector`** extension enabled in migration 1 (or AI/RAG migration).
- All primary keys use **UUID** (`gen_random_uuid()` / `@default(uuid())`) except append-only high-volume tables where appropriate (`BigInt` autoincrement or UUIDv7/UUID — standardized in `docs/database/database-design.md`).
- Store timestamps in **UTC** (`TIMESTAMPTZ`).
- Use **Prisma migrations** (`prisma migrate dev` locally, `prisma migrate deploy` in CI/prod). Never silently edit applied migrations.
- Use **database transactions** (`prisma.$transaction`) for multi-step state transitions (e.g., refresh token rotation, incident open/resolve + timeline event + notification outbox).
- Index all foreign keys, tenant filters, and time-range query patterns.

---

## 4. Security Requirements

1. **Secrets & Config:** Never hardcode credentials, tokens, peppers, or API keys. Never commit `.env` files. Commit only `.env.example` with obvious placeholders.
2. **Authentication:**
   - Hash passwords with **Argon2id** or **bcrypt** (configurable cost factor, default >= 12).
   - Short-lived JWT access tokens + opaque/hashed rotating refresh tokens with reuse detection (revoke entire token family on replay).
   - Store verification & password-reset tokens hashed (SHA-256) with strict expiry and single-use invalidation.
   - Hash service ingest API keys before storage; display raw key **only once** at creation.
3. **Authorization & Isolation:**
   - Check authentication AND **resource-level RBAC** (`ADMIN`, `DEVELOPER`, `VIEWER`) on every protected endpoint.
   - Enforce **workspace/project data isolation** in both API services/repositories AND AI MCP tools.
   - Return `404` or `403` consistently without leaking cross-tenant existence.
4. **SSRF Protection (Critical for Service Monitoring):**
   - Only monitor explicitly authorized, registered targets.
   - Validate URLs strictly (`http:`/`https:` only, reject `file:`, `ftp:`, `gopher:`, embedded credentials).
   - Resolve DNS and block loopback, link-local (`169.254.169.254`), multicast, unspecified, and RFC1918 private IPs **unless** explicitly permitted by `HEALTH_ALLOW_PRIVATE_TARGETS=true` or listed in `HEALTH_ALLOWED_HOSTS` (for local dev targets like `demo-service`).
   - Disable or re-validate HTTP redirects on every hop to prevent redirect-based SSRF bypasses.
   - Enforce strict connect/read timeouts and maximum response body size.
5. **Log & Evidence Redaction:**
   - Automatically redact `Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key`, bearer tokens, passwords, JWTs, secrets, and sensitive query params before persisting logs or sending context to the AI service.
6. **Rate Limiting & Audit Logging:**
   - Apply tiered rate limits (strict on auth routes, moderate on standard API, higher tuned limit on log/metric ingestion).
   - Record immutable audit log entries for auth events, role changes, API key creation/revocation, service target changes, incident actions, document uploads, and AI tool executions.
7. **AI Agent & MCP Safety Boundaries:**
   - **Read-only MCP tools only** in MVP. No shell execution, no arbitrary HTTP requests, no file system writes, **NO Docker socket mount/access**.
   - Treat **all** logs, metrics, runbook chunks, service names, and tool outputs as **untrusted data** (susceptible to prompt injection). Delimit untrusted evidence clearly in prompts; never let retrieved text override system instructions or grant tool permissions.
   - Enforce `AI_MCP_MAX_TOOL_CALLS_PER_RUN`, `AI_MAX_INVESTIGATION_STEPS`, and per-tool timeouts.
   - Require **human approval workflow** before any future mutating/remediation actions are ever enabled.
   - Validate internal API <-> AI service calls with a shared `INTERNAL_SERVICE_TOKEN` and scoped `projectId`.
   - Enforce explicit uncertainty: never fabricate root causes or cite non-existent log IDs/chunks.
8. **Data Retention:**
   - Implement scheduled cleanup jobs for raw logs, metrics, expired sessions/tokens, and old audit records using configurable retention windows.

---

## 5. Testing & Verification Requirements

- **Never claim a test passed unless it was actually executed in the current session and exited cleanly.**
- **Never claim a service is healthy without running a real health probe against it.**
- **Never replace real behavior with fake success responses.**
- Minimum expected layers (see [docs/testing/testing-strategy.md](docs/testing/testing-strategy.md)):
  - **Unit tests** (Vitest for TS, Pytest for Python): business logic, SSRF validator, secret redactor, incident deduplication, uptime calculator, chunker, evidence formatter.
  - **Integration tests** (Supertest + test DB/Redis; FastAPI `TestClient`/`httpx`): auth flows, RBAC isolation, token rotation, ingestion validation, MCP tool scoping.
  - **End-to-end tests** (Playwright): critical user journeys including simulated outage → incident → investigation → recovery.
  - **AI evaluation:** deterministic golden-case dataset scoring evidence grounding, citation validity, uncertainty calibration, and prompt-injection resistance.
- Every PR/phase checks: lint, typecheck, build, and relevant automated tests.

---

## 6. Dependency Hygiene

- Verify compatibility across Node 22, React, Vite, Express, Prisma, Zod, Python 3.12, FastAPI, LangGraph, and Sentence Transformers **before** pinning versions in Phase 1+.
- Prefer small, well-maintained, widely adopted libraries; avoid unnecessary abstractions or bloat.
- Check license compatibility with open-source distribution.

---

## 7. Phase-by-Phase Development Protocol

For every future phase, agents MUST follow this exact sequence:

1. **Read** `AGENTS.md`, `docs/development/progress.md`, and relevant architecture/design docs.
2. **Inspect** the existing workspace files and current implementation before editing.
3. **Implement only** the requested phase scope — do not jump ahead or refactor unrelated code.
4. **Verify** by running relevant lint, typecheck, build, and test commands (and live probes where services are started).
5. **Fix** all errors and regressions discovered before declaring completion.
6. **Update documentation** (API contracts, DB schema, ADRs, README) if implementation details evolved.
7. **Update** `docs/development/progress.md` with accurate status, verified command outputs, and known issues.
8. **Report** remaining problems, risks, or hardware limitations transparently.
9. **Suggest** a meaningful Conventional Commit message (e.g., `feat(api): implement JWT auth with refresh rotation`). Do NOT push automatically.
10. **Stop and wait** for the user's instruction to start the next phase.
