# TracePilot AI — Project Handoff Guide

> **Status as of 2026-12-23:** **Post-Phase 15A Defect Resolution, Quality Review & Engineering Knowledge Transfer Completed.**
> Local Git checkpoints created on `main` through `cffc70b` (no remote push). See [docs/testing/final-defect-resolution-report.md](docs/testing/final-defect-resolution-report.md) and the 23 source-grounded engineering guides in [docs/learning/00-LEARNING-ROADMAP.md](docs/learning/00-LEARNING-ROADMAP.md).

---

## 1. Current Architecture & Technology Stack

TracePilot AI is a **local-first, modular monorepo** designed for **Windows 11, 16 GB RAM, NVIDIA RTX 2050 (4 GB VRAM)** with zero mandatory paid services.

- **Frontend (`apps/web`)**: React 19, TypeScript (strict), Vite 6, Tailwind CSS 4, Radix/shadcn UI, React Router 7, TanStack Query 5, Zustand 5, React Hook Form + Zod, Recharts 2, Socket.IO Client 4.8.
- **API Server (`apps/api`)**: Node.js 22 LTS, Express.js, TypeScript, Prisma ORM `7.10.1` (`@prisma/adapter-pg` + single `pg.Pool`), Redis (`ioredis`), BullMQ, Socket.IO `4.8.1`, Zod, Pino structured logging, Argon2id + `jose` HS256 JWT + rotating `HttpOnly` refresh tokens.
- **Background Worker (`apps/worker`)**: Node.js 22, TypeScript, BullMQ `5.81.6`, pure `pg.Pool` worker repositories for health probing, missed-slot coalescing, incident evaluation (7 built-in rules), email outbox delivery (Mailpit/Nodemailer), AI investigations (`concurrency: 1`), knowledge indexing, and hourly batched retention cleanup.
- **AI Service (`apps/ai-service`)**: Isolated Python `3.12` environment managed by `uv` (`pyproject.toml` + `uv.lock`), FastAPI, Pydantic v2, pluggable `OllamaProvider` (`qwen3:4b`, `think: false`, semaphore `= 1`), CPU-offloaded `sentence-transformers/all-MiniLM-L6-v2` (384-dim embeddings, `EMBEDDING_DEVICE=cpu`), Ruff & Pytest.
- **Shared Packages (`packages/*`)**:
  - `@tracepilot/shared-types`: Shared DTOs, enums, event contracts.
  - `@tracepilot/validation`: Shared Zod schemas.
  - `@tracepilot/monitoring`: SSRF-safe target allowlist, DNS-pinned HTTP/HTTPS probe engine, health state machine, realtime types.
- **Infrastructure (`infrastructure/docker/`)**: PostgreSQL `16.15` (`pgvector` `0.8.6`, port `5434`), Redis `7` (port `6380`), optional Mailpit (`axllent/mailpit:v1.35.1`, SMTP `1025`, UI `8025`).

### Local Service Ports
| Service | Default URL / Port |
| --- | --- |
| Web Frontend (`apps/web`) | `http://127.0.0.1:5174` |
| Express API (`apps/api`) | `http://127.0.0.1:4100` |
| FastAPI AI Service (`apps/ai-service`) | `http://127.0.0.1:8101` |
| PostgreSQL + `pgvector` | `127.0.0.1:5434` (`tracepilot_dev` / `tracepilot_test`) |
| Redis | `127.0.0.1:6380` |
| Mailpit (SMTP / Web UI) | `127.0.0.1:1025` / `http://127.0.0.1:8025` |
| Ollama | `http://127.0.0.1:11434` (`qwen3:4b`) |
| Demo Service (`examples/demo-service`) | `http://127.0.0.1:4200` |

---

## 2. Completed Phases

All completed phases are logged with exact verification outputs in [docs/development/progress.md](docs/development/progress.md):

| Phase | Summary |
| --- | --- |
| **Phase 0** | Architecture, ADRs, API/DB specs, directory skeleton |
| **Phase 1 & 1.1** | Monorepo scaffolding, Docker core (`postgres+pgvector`, `redis`), health probes, CI |
| **Phase 2A–2E** | Prisma schema, Argon2id auth, JWT + rotating refresh tokens, Mailpit outbox, RBAC, workspaces/projects/environments, audit logs |
| **Phase 3A–3C** | Branding, dark/light design system, app shell, auth UI, workspace/project/env/member/audit UI |
| **Phase 4A–4C.2** | Authorized service registration, SSRF-safe HTTP probing, BullMQ scheduling, stats/timeseries, real-time Socket.IO dashboard |
| **Phase 5 & 5.1** | Structured log ingestion, secret redaction, Socket.IO Live Logs, retention, XSS & rate-limit tests |
| **Phase 6** | Application metrics ingestion, mergeable histogram quantiles, analytics dashboard |
| **Phase 7 & 7.1** | Deterministic incident detection (7 rules), lifecycle/optimistic concurrency, real-time evidence snapshots, Vite prod bundle fix |
| **Phase 8A & 8A.1** | Local LLM backend (`FastAPI` + `Ollama qwen3:4b`), BullMQ investigation queue, runtime validation, retry/timeout hardening |
| **Phase 8B** | Frontend AI Investigation UI, evidence explorer, categorical confidence, history & historical telemetry links |
| **Phase 9A** | Knowledge base backend (`pgvector(384)`, CPU MiniLM, 12 runbooks / 120 chunks, hybrid RRF search, 24-query eval) |
| **Phase 9B** | Knowledge base UI, persisted runbook snapshots (`K` refs), separated `E`/`K` citation validation, real `qwen3:4b` demo & full regression verification |
| **Phase 10** | Initial local Git commit (`f8dca9a`), `langgraph==1.3.5` typed 8-node `StateGraph` (`app/graph/`), conditional retry & E/K citation verification, sanitized node timings, E2E runner hardening (`test:ai` 27/27, live `qwen3:4b` `40,395 ms`, `test:investigations` 4/4, `test:knowledge` 6/6, `test:web` 48/48 single-worker, **5/5** E2E specs, `npm run health` **PASS**) |
| **Phase 11** | Official read-only MCP server (`mcp==1.30.0`, `FastMCP` + `ClientSession` + stdio `python -m app.mcp`), 7 read-only tools via Express `/api/v1/internal/mcp/tools/*` reusing existing repositories, server-bound scope headers, secret redaction, `MCP_TOOL_EXECUTED`/`MCP_TOOL_DENIED` audit trail, bounded deterministic `enrich_with_mcp` LangGraph node (`lg-v1.1.0`), `test:ai` 33/33, `test:mcp` 3/3, `test:investigations` 4/4, live `qwen3:4b` MCP-assisted investigation verified (`HTTP 200`, 3 audited MCP calls) |
| **Phase 12** | Conversational AI Assistant (`20261223150000_add_assistant_conversations`, `10` migrations total), Express `assistant` module (CRUD, bounded history, cancel, RBAC, audit), FastAPI `/api/v1/assistant/chat` + LangGraph `lg-chat-v1.0.0`, desktop `AssistantPage` (`SafeMarkdown`, code blocks, clickable citations, MCP tool panel, dark/light themes), `test:ai` 37/37, `test:assistant` 2/2, `test:mcp` 3/3, `test:investigations` 4/4, `assistant-ui` 1/1, live 2-turn `qwen3:4b` chat verified, 3 screenshots in `docs/screenshots/phase-12/` |
| **Phase 13** | Notification Center & Alert Preferences (`20261223164500_add_notifications_and_preferences`, `11` migrations total), persistent notifications + dedupe, per-user preferences, `ALERT_NOTIFICATION` via existing `email_deliveries` + BullMQ + Mailpit outbox, header bell dropdown + `/notifications` + preferences card, `test:notifications` 1/1, `test:incidents` 1/1, `test:investigations` 4/4, `notifications-ui` 1/1, live Mailpit delivery verified, 2 screenshots in `docs/screenshots/phase-13/` |
| **Phase 14** | Final hardening, duplicate route cleanup, cold-MiniLM RAG timeout fix (`45s`/`50s`, verified `OK` in `18,663ms` with `K001`), standalone worker auto-incident notifications, `NotificationMenu` crash fix, zero-dependency Prometheus `/metrics` + optional `observability` Compose profile, full regression (**13/13** backend suites, **50/50** web, **37/37** AI, `typecheck`/`lint`/`build`/`health` exit **0**) |
| **Phase 15** | Official npm audit documented (4 moderate, 5 high; no forced upgrades), `ECHOED_QUESTION` retry guard in `assistant_workflow.py`, GitHub-ready `README.md` with Mermaid diagram & 10 screenshots, 6 portfolio docs in `docs/portfolio/`, repo hygiene verified, `format:check` **Pass**, `test:ai` **37/37** |

---

## 3. Repository Structure

```text
.
├── apps/
│   ├── api/                 # Express modular API, Prisma schema & 9 migrations, Socket.IO server
│   ├── web/                 # React + Vite SPA dashboard & Vitest/RTL tests
│   ├── worker/              # BullMQ workers (health, incidents, email, AI, knowledge, retention)
│   └── ai-service/          # Python 3.12 (uv) FastAPI + Ollama + CPU MiniLM service
├── packages/
│   ├── shared-types/        # Shared TS DTOs, enums, event contracts
│   ├── validation/          # Shared Zod validation schemas
│   └── monitoring/          # SSRF guard, DNS-pinned HTTP prober, state machine, realtime types
├── examples/
│   ├── demo-service/        # Standalone target app, log producer, metrics reporter, workload demo
│   └── knowledge-base/      # 12 sample runbooks + 24-query evaluation.json
├── infrastructure/
│   ├── docker/              # docker-compose.yml & pgvector init SQL
│   ├── prometheus/          # Placeholder (.gitkeep) for future observability profile
│   └── otel-collector/      # Placeholder (.gitkeep) for future observability profile
├── docs/
│   ├── api/                 # REST & WebSocket docs + Postman collections
│   ├── architecture/        # System, auth, monitoring, knowledge & AI investigation flows
│   ├── database/            # Schema design & ER diagram
│   ├── decisions/           # ADRs 0001–0008
│   ├── development/         # Roadmap, UI design, local setup, progress log
│   ├── screenshots/         # Real Chrome captures (phase-3a through phase-9b)
│   └── testing/             # Testing & AI evaluation strategy
├── scripts/                 # Health check, E2E harness, AI runner, knowledge seed/eval
├── tests/e2e/               # 5 Playwright E2E lifecycle specs
├── AGENTS.md                # Authoritative engineering guide & phase workflow rules
├── GEMINI.md                # Concise AI session startup guide
└── PROJECT_HANDOFF.md       # This handoff document
```

---

## 4. Database & Migration Status

All **9 additive Prisma migrations** are applied in `apps/api/prisma/migrations/` (both `tracepilot_dev` and `tracepilot_test`):

1. `20261219162200_init_auth_workspace_foundation`
2. `20261219172100_add_email_outbox_deliveries`
3. `20261220120000_add_service_monitoring_foundation`
4. `20261220140000_add_service_scheduling_and_windows`
5. `20261220163000_add_structured_logs_and_credentials`
6. `20261220173000_add_application_metrics_and_scopes`
7. `20261221050000_add_incident_detection_and_management`
8. `20261221120000_add_incident_investigations`
9. `20261222120000_add_knowledge_base`

**Preserved demo/verification data:**
- Orders API incident `6ad13537-3b97-4b66-aa41-b52c01f10b6b`
- Completed Phase 8B investigation `86e1ed24-71d5-4da3-b952-a9d56630267a`
- Completed Phase 9B RAG investigation `25b476af-2ac0-425b-a80b-752766895dcf` (with `K001`–`K003` runbook snapshots + 14 distinct `E` refs)
- 12 runbooks / 120 persisted 384-dim chunks in `tracepilot_dev`

Never run database resets (`prisma migrate reset`) against `tracepilot_dev`.

---

## 5. Local Startup & Testing Commands

```powershell
# Infrastructure
npm run infra:up          # PostgreSQL (5434) + Redis (6380)
npm run mail:up           # Mailpit (1025 / 8025)
npm run health            # Verify API, PG, pgvector, Redis, AI, FastAPI, Web

# Development servers
npm run dev               # API + Worker + Web
npm run dev:all           # API + Worker + Web + FastAPI AI service
npm run demo:healthy      # Optional demo target on 127.0.0.1:4200

# Knowledge base utilities
npm run knowledge:seed
npm run knowledge:evaluate

# Quality & Tests (prefer sequential runs on 16 GB Windows laptops)
npm run lint:ai
npm run typecheck
npm run lint
npm run build
npm run format:check
npm run test:web          # 10 files / 48 tests
npm run test:knowledge    # 6 tests (real PG + fixture)
npm run test:investigations # 4 tests
npm run test:ai           # 21 Pytest tests
$env:E2E_SKIP_SCREENSHOTS='1'; npm run test:e2e   # 5 Playwright specs (isolated tracepilot_test)
```

---

## 6. AI Investigation & RAG Data Flow

1. **Trigger:** User with `AI_INVESTIGATION_CREATE` submits `POST .../incidents/:incidentId/investigations`. Express creates a `QUEUED` record (deduplicated by active fingerprint partial unique index) and enqueues a BullMQ job on `tracepilot-ai-investigations` (`concurrency: 1`).
2. **Evidence & RAG Snapshot:** Worker transitions to `RUNNING`, gathers bounded/sanitized telemetry (`E001..En`), queries Phase 9A hybrid retrieval (semantic `pgvector` cosine + parameterized PostgreSQL lexical FTS fused with RRF) for up to **3** relevant runbook excerpts (`K001..K003`), and persists both inside `evidenceSnapshot` before inference (retries reuse the exact snapshot).
3. **Inference (`apps/ai-service`):** Authenticated via `X-Internal-Service-Token`, FastAPI redacts secrets again, wraps untrusted telemetry and runbook text separately, invokes `OllamaProvider` (`qwen3:4b`, `think: false`, semaphore `= 1`), validates structured Pydantic output plus **every `E` and `K` citation ID** (including inline `K` mentions in reasoning), and allows at most 1 controlled retry.
4. **Persistence & UI:** Worker stores the completed result + audit event and emits a lightweight Socket.IO invalidation notification. `apps/web` renders categorical confidence, honest uncertainty/empty states, clickable `E` telemetry citations, and distinct clickable `K` runbook source dialogs. Core monitoring works 100% when `ai-service` or Ollama is offline.

---

## 7. Remaining Features & Known Limitations

- **Agentic AI:** **LangGraph workflows (`lg-v1.1.0` & `lg-chat-v1.0.0`), official read-only MCP server/client (`mcp==1.30.0`, 7 tools, immutable audit trail), and desktop Conversational AI Assistant UI are all implemented and verified.** Cold CPU MiniLM `search_knowledge_base` calls through MCP can exceed Express's `15s` internal search timeout and degrade gracefully.
- **Notifications:** **Completed & verified in Phase 13** — persistent in-app notifications, dedupe keys, header bell dropdown, `/notifications` history page, per-user preferences, and email alert delivery via the existing Mailpit/BullMQ transactional outbox.
- **Observability profiles (not started):** `infrastructure/prometheus/` and `infrastructure/otel-collector/` contain only `.gitkeep`.
- **Knowledge Base limits:** Markdown and UTF-8 text only (no PDF upload yet); exact `pgvector` search (no HNSW index yet); small 24-query demo eval corpus.
- **Test harness note:** On Windows, parallel jsdom workers in `npm run test:web` can hit timeouts while loading lazy routes; single-worker execution (`node node_modules/vitest/vitest.mjs run --root apps/web --maxWorkers=1`) passes **48/48**. `scripts/run-e2e.mjs` was hardened to call Playwright CLI directly without `npx.cmd`/`shell: true` and with bounded probe/cleanup timeouts.
- **Local service note:** All local services (API `4100`, PostgreSQL `5434`, `pgvector v0.8.6`, Redis `6380`, FastAPI `8101` with `qwen3:4b`, Web `5174`) are **UP** and passing `npm run health` (2026-12-23).
- **Git hygiene:** Initial local commit created on `main` (no remote push). `.gitignore` now ignores `*.tmp.json` and `.e2e-state.tmp.json`.

---

## 8. Instructions for the Next Coding Agent

1. Read [AGENTS.md](AGENTS.md), [GEMINI.md](GEMINI.md), and [docs/development/progress.md](docs/development/progress.md) first.
2. Run `npm run health` and inspect `git status` before making changes.
3. Preserve all existing database records, embeddings, completed RAG investigations, and `docs/screenshots/`.
4. Keep changes strictly scoped to the next requested phase (do not jump ahead). Do not auto-commit or push.
5. Verify with real commands (`lint:ai`, `typecheck`, `lint`, `build`, `format:check`, targeted/full tests sequentially, and `health`) before marking any phase complete.
6. Keep core monitoring 100% independent of AI/Ollama availability and enforce strict read-only boundaries on any future MCP tools.
