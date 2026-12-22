# Development Roadmap

TracePilot AI is built incrementally in verified phases. Each phase produces a working, testable vertical slice before moving on.

> **Note (2026-12-22):** This document retains the original high-level Phase 0–9 blueprint. During execution, phases were split into smaller verified vertical slices (Phases `0` through `9B`, all **Completed & Verified**). See [progress.md](progress.md) for the live phase-by-phase tracker and [PROJECT_HANDOFF.md](../../PROJECT_HANDOFF.md) for exact current status.

---

## Implementation Status vs Original Blueprint

| Original Phase | Delivered In | Status |
| --- | --- | --- |
| **Phase 0** — Architecture & Docs | Phase 0 | **Completed** |
| **Phase 1** — Foundation & Scaffolding | Phase 1 & 1.1 | **Completed & Verified** |
| **Phase 2** — Auth, Workspaces & Security | Phases 2A–2E, 3B, 3C | **Completed & Verified** |
| **Phase 3** — Service Monitoring & Demo | Phases 4A–4C.2 | **Completed & Verified** |
| **Phase 4** — Logs, Metrics & Streaming | Phases 5, 5.1, 6 | **Completed & Verified** |
| **Phase 5** — Incident Detection | Phases 7, 7.1 *(in-app/email alert notifications pending)* | **Core Completed & Verified** |
| **Phase 6** — Frontend Core Dashboard | Phases 3A–3C, 4C, 5, 6, 7, 8B, 9B | **Completed & Verified** |
| **Phase 7** — RAG Knowledge Base | Phases 9A, 9B *(PDF upload & HNSW index pending)* | **Core Completed & Verified** |
| **Phase 8** — Local LLM / Agentic AI | Phases 8A, 8A.1, 8B, 9B *(LangGraph, read-only MCP & chat pending)* | **Single-shot RAG Completed & Verified** |
| **Phase 9** — Observability & Polish | Pending *(Phase 10+)* | **Pending** |

---

## Phase Overview

| Phase | Title | Core Goal | Depends On |
| --- | --- | --- | --- |
| **Phase 0** | Architecture & Documentation | Blueprint, standards, ADRs, schema/API specs, directory skeleton | — |
| **Phase 1** | Foundation & Workspace Scaffolding | npm workspaces, TS configs, Docker core (`postgres+pgvector`, `redis`), API/Worker/Web skeletons, Python 3.12 `uv` skeleton, health probes, CI | Phase 0 |
| **Phase 2** | Auth, Workspaces & Security Base | Registration, login, JWT + refresh rotation, password reset, email verify, sessions, RBAC, projects, environments, audit logs, Mailpit profile | Phase 1 |
| **Phase 3** | Service Monitoring & Demo Target | Authorized services, SSRF guard, API keys, dependency map, BullMQ health prober, uptime history, `examples/demo-service` | Phase 2 |
| **Phase 4** | Logs, Metrics & Real-Time Streaming | Ingestion endpoints, secret redaction, FTS + cursor pagination, metric rollups, Socket.IO gateway, retention cleanup job | Phase 3 |
| **Phase 5** | Incident Detection & Notifications | Threshold rules, fingerprint deduplication, timeline, acknowledge/resolve, auto-recovery, in-app + optional email notifications | Phase 4 |
| **Phase 6** | Frontend Core Dashboard & Incident UI | Design system, dark/light themes, all core pages (Overview, Projects, Services, Incidents, Live Logs, Metrics, Notifications, Settings) | Phase 5 |
| **Phase 7** | RAG Knowledge Base & Python AI Service | FastAPI + `uv` service, doc upload/parsing/chunking, CPU `all-MiniLM-L6-v2` embeddings, `pgvector` HNSW search, citations | Phase 5 |
| **Phase 8** | Agentic AI Investigation (LangGraph + MCP) | Read-only MCP tools, internal API endpoints, LangGraph workflow, Ollama `qwen3:4b`, grounding validator, follow-up chat, AI Assistant & Incident AI UI, graceful offline degradation | Phase 6, 7 |
| **Phase 9** | Observability, Hardening & Portfolio Polish | Optional Prometheus + OTel profiles, Playwright E2E, AI evaluation suite, security review, demo walkthrough, polished README & screenshots | Phase 8 |

---

## Detailed Phase Scopes & Acceptance Criteria

### Phase 1 — Foundation & Workspace Scaffolding
- **Scope:**
  - Root `package.json` with npm workspaces (`apps/web`, `apps/api`, `apps/worker`, `packages/shared-types`, `packages/validation`).
  - Verify compatible stable versions before pinning.
  - Shared `tsconfig.base.json`, ESLint, Prettier, Vitest configs.
  - `infrastructure/docker/docker-compose.yml` with core (`postgres` using `pgvector/pgvector:pg16`, `redis`) and placeholder profiles (`ai`, `observability`, `mail`, `demo`).
  - Prisma baseline initialized with `pgvector` extension migration.
  - Minimal `apps/api` (`/healthz`, `/readyz`, Pino logger, Zod env validation, error middleware), `apps/worker` (BullMQ boot + graceful shutdown), `apps/web` (Vite + React + Tailwind starter), `apps/ai-service` (`pyproject.toml` pinned to Python `3.12` via `uv`, `/healthz`).
  - `.github/workflows/ci.yml` running lint, typecheck, build, and tests.
- **Acceptance Criteria:**
  - `postgres` and `redis` pass Docker healthchecks.
  - `GET /api/v1/healthz` and `GET /api/v1/readyz` return real status.
  - `apps/ai-service` starts via `uv` and passes `GET /healthz`.
  - Lint, typecheck, and build succeed with zero errors.
- **Verification Commands (Planned):** `npm run lint`, `npm run typecheck`, `npm run build`, `npm test`, `uv run pytest` (in `apps/ai-service`).

### Phase 2 — Auth, Workspaces & Security Base
- **Scope:** Full Prisma schema for identity/auth/workspaces/audit; registration, login, logout, access + rotating refresh tokens with reuse detection, email verification, password reset, active session management, RBAC middleware (`ADMIN`/`DEVELOPER`/`VIEWER`), project/member/environment CRUD, rate limiting, audit logging.
- **Acceptance Criteria:**
  - Replayed refresh token revokes the entire token family.
  - Cross-project access returns `403`/`404` in Supertest integration tests.
  - Verification/reset tokens stored hashed and invalidated after single use.
  - Passwords hashed with bcrypt/Argon2id; no secrets logged.

### Phase 3 — Service Monitoring & Demo Target
- **Scope:** Service CRUD, explicit `isAuthorizedTarget` flag, service API keys (hashed, shown once), dependency graph, strict SSRF validator (DNS resolution, IP blocklist, redirect policy, timeout), BullMQ repeatable health probes, availability history, uptime calculation, `examples/demo-service` with controllable fault endpoints.
- **Acceptance Criteria:**
  - SSRF tests block `169.254.169.254`, `file://`, embedded credentials, and non-allowlisted loopback/private targets.
  - Health prober detects `demo-service` healthy → degraded/down → healthy transitions and persists real latency/status.

### Phase 4 — Logs, Metrics & Real-Time Streaming
- **Scope:** API-key-authenticated `/ingest/logs` and `/ingest/metrics`, secret redaction pipeline, PostgreSQL `TSVECTOR` full-text search + cursor pagination, metric aggregation queries, Redis Pub/Sub → Socket.IO room-scoped streaming, batched retention cleanup worker.
- **Acceptance Criteria:**
  - Ingested Bearer tokens/passwords/API keys are redacted before DB persistence and WebSocket broadcast.
  - Live log events stream only to authorized members of the owning project room.
  - Retention job deletes only expired records in bounded batches.

### Phase 5 — Incident Detection & Notifications
- **Scope:** Incident rules (`HEALTH_CHECK`, `ERROR_RATE`, `LATENCY_P95`), transactional incident creation with partial unique fingerprint index, occurrence deduplication, timeline events, acknowledge/resolve/notes endpoints, automatic recovery detection, in-app notifications, optional SMTP email notifications (Mailpit), user alert preferences.
- **Acceptance Criteria:**
  - Repeated failures increment `occurrenceCount` on a single active incident (zero duplicates).
  - Recovery after `recoveryThreshold` successes resolves incident with `AUTO_RECOVERED` and logs duration.

### Phase 6 — Frontend Core Dashboard & Incident UI
- **Scope:** Tailwind + shadcn/ui design system tokens (dark default + light toggle), app shell with sidebar & top bar, TanStack Query + Zustand + RHF/Zod, Recharts visualizations, Socket.IO client hook, all core screens except live AI streaming widgets (ready to slot in during Phase 8).
- **Acceptance Criteria:**
  - Every page implements loading skeletons, empty states, error states, and toasts.
  - Responsive layout works at desktop, tablet, and narrow viewports; accessible keyboard nav & contrast.

### Phase 7 — RAG Knowledge Base & Python AI Service
- **Scope:** Document upload API (`.md`, `.txt`, `.pdf`, <= 10 MB), BullMQ `embed-document` job, Python FastAPI parser + recursive chunker + CPU `all-MiniLM-L6-v2` embedder + `pgvector` HNSW storage + project-scoped cosine search endpoint + Knowledge Base UI page.
- **Acceptance Criteria:**
  - Uploading a runbook transitions `PENDING` → `PROCESSING` → `READY` with accurate `chunkCount`.
  - Cross-project semantic search never returns another project's chunks.
  - Embedding runs on CPU without allocating RTX 2050 VRAM.

### Phase 8 — Agentic AI Investigation (LangGraph + MCP)
- **Scope:** Internal read-only MCP endpoints on `apps/api`, MCP tool definitions & execution audit log, LangGraph state graph, Ollama (`qwen3:4b`) integration, strict token budgeting, XML-delimited untrusted evidence prompting, deterministic citation/ID validator, conversational follow-up Q&A, Incident Investigation AI panel + AI Assistant page, graceful offline degradation banner.
- **Acceptance Criteria:**
  - Core monitoring remains 100% functional when Ollama or `ai-service` is stopped.
  - Every cited `evidenceRef.id` in final output exists in the run's real MCP tool outputs.
  - Prompt-injection fixture embedded in logs cannot trigger unauthorized tool calls or fabricate root causes.
  - Tool call count never exceeds `AI_MCP_MAX_TOOL_CALLS_PER_RUN`.

### Phase 9 — Observability, Hardening & Portfolio Polish
- **Scope:** Optional Docker Compose `observability` profile (Prometheus scraping `/metrics` + OTel Collector), Playwright E2E suite (demo outage → incident → investigation → recovery), AI evaluation benchmark report, security checklist audit, sample runbooks for `demo-service`, updated README with architecture diagrams & verified setup guide.
- **Acceptance Criteria:**
  - E2E suite passes against local stack.
  - AI eval report documents real measured grounding/citation/injection scores (never fabricated).
  - Clean fresh-clone setup instructions verified.
