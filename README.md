# TracePilot AI

**Local-first AI-powered application monitoring, observability, and incident investigation platform.**

TracePilot AI connects authorized services, monitors HTTP/HTTPS health with SSRF protections, ingests redacted structured logs and application metrics, detects and deduplicates incidents deterministically, and assists triage using local LLMs (`qwen3:4b`), workspace-isolated RAG (`pgvector` + CPU `all-MiniLM-L6-v2`), LangGraph workflows, and strictly read-only MCP tools.

> **Status:** All 15 planned development phases completed locally on `main`. Engineered for **Windows 11, 16 GB RAM, NVIDIA RTX 2050 (4 GB VRAM)** with zero mandatory paid APIs or cloud credentials.

---

## Problem Statement

When services fail, debugging context is split across health probes, noisy logs, metric intervals, alert history, and scattered runbooks. Solo engineers and small teams often lack affordable self-hosted tools that correlate these signals safely without sending internal telemetry to external LLM APIs.

TracePilot AI keeps core monitoring **100% deterministic and operational even when Ollama or the AI service is offline**, and layers bounded, citation-verified AI investigation and chat strictly on top of authorized read-only data.

---

## Main Features

- **Authentication & Security:** Argon2id password hashing, HS256 JWT access tokens (`15m`), rotating `HttpOnly` refresh tokens with reuse family revocation, email verification/reset via Mailpit outbox, RBAC (`ADMIN`, `DEVELOPER`, `VIEWER`), workspace/project/environment isolation, and immutable audit logs.
- **Service Monitoring:** Authorized endpoint registration, DNS-pinned SSRF-safe HTTP/HTTPS probing, BullMQ scheduling with missed-slot coalescing, latency/uptime statistics, and real-time Socket.IO updates.
- **Structured Logs & Metrics:** API-key-authenticated ingestion (`logs:write`, `metrics:write`), automatic secret redaction, real-time log explorer, mergeable histogram quantiles (`p50`/`p95`/`p99`), and hourly batched retention cleanup.
- **Deterministic Incident Management:** 7 built-in alert rules, optimistic concurrency lifecycle transitions (`OPEN` → `ACKNOWLEDGED` → `INVESTIGATING` → `RESOLVED`), sanitized evidence snapshots, and automatic recovery detection.
- **AI Incident Investigations (LangGraph):** Typed 8-node `StateGraph` (`lg-v1.1.0`) backed by local Ollama (`qwen3:4b`, `think: false`, semaphore `= 1`), persisted runbook snapshots (`K001–K003`), strict `E`/`K` citation validation, and bounded retries.
- **Workspace Knowledge Base (RAG):** Markdown/text ingestion, tokenizer-aware chunking, CPU-offloaded `sentence-transformers/all-MiniLM-L6-v2` (384-dim embeddings), `pgvector` cosine + PostgreSQL FTS hybrid RRF search.
- **Read-Only MCP Server & Client (`mcp==1.30.0`):** Official Python `FastMCP` server + `ClientSession` (plus stdio entrypoint `python -m app.mcp`) exposing 7 strictly read-only tools via an authenticated Express internal gateway with immutable `MCP_TOOL_EXECUTED`/`MCP_TOOL_DENIED` audit entries.
- **Conversational AI Assistant (`lg-chat-v1.1.0`):** Persistent multi-turn conversations, deterministic intent routing (including `FOLLOW_UP` skipping MCP telemetry to preserve verbatim history), safe React Markdown rendering (no `dangerouslySetInnerHTML`), fenced code blocks, clickable citations, and collapsible MCP tool summaries.
- **Notification Center & Alert Preferences:** Persistent in-app notifications, dedupe keys, header bell dropdown, `/notifications` history page, per-user preferences, and email delivery via the existing BullMQ + Nodemailer/Mailpit transactional outbox.
- **Observability:** Zero-dependency Prometheus `GET /metrics` endpoint with low-cardinality route/status counters and latency histogram, plus optional `--profile observability` Docker Compose services (`prometheus`, `otel-collector`).

---

## Architecture Overview

```mermaid
flowchart LR
  Web["apps/web<br/>React 19 + Vite SPA<br/>:5174"] -->|"REST + Socket.IO"| API["apps/api<br/>Express + Prisma<br/>:4100"]
  API --> PG[("PostgreSQL 16<br/>+ pgvector :5434")]
  API --> Redis[("Redis 7<br/>+ BullMQ :6380")]
  Worker["apps/worker<br/>BullMQ Workers"] --> PG
  Worker --> Redis
  Worker --> Mailpit["Mailpit SMTP<br/>:1025 / :8025"]
  API -->|"Internal Token +<br/>Scope Headers"| AI["apps/ai-service<br/>FastAPI + LangGraph<br/>+ FastMCP :8100"]
  AI -->|"Read-only MCP"| API
  AI --> Ollama["Ollama<br/>qwen3:4b :11434"]
  AI --> MiniLM["CPU MiniLM<br/>384-dim"]
```

### AI Investigation, RAG & MCP Flow

1. User triggers an investigation (or sends a chat message). Express verifies RBAC, persists the `QUEUED` record/user message, and calls FastAPI with `X-Internal-Service-Token` plus server-bound `X-Workspace-Id` / `X-Project-Id` / `X-Environment-Id` headers.
2. **LangGraph (`apps/ai-service/app/graph/`):** Validates input, loads persisted `K`-series runbook snapshots (investigations) or runs hybrid RAG (chat), executes bounded read-only **MCP** tools (`max_tool_calls=4`), frames untrusted text inside escaped delimiters, invokes `qwen3:4b`, validates strict JSON and citation IDs (`E`/`K`/`S`/`L`/`M`/`I`/`V`), and performs at most 1 bounded retry (including `ECHOED_QUESTION` detection).
3. Every MCP call hits Express `/api/v1/internal/mcp/tools/*`, reuses existing repositories/services, redacts secrets, and writes an immutable `AuditLog` row. **Tool schemas never accept model-supplied `workspaceId`, `projectId`, or `environmentId`.**

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript (strict), Vite 6, Tailwind CSS 4, Radix UI, React Router 7, TanStack Query 5, Zustand 5, Recharts 2, Socket.IO Client 4.8 |
| API | Node.js 22, Express 4, Prisma 7.10.1 (`@prisma/adapter-pg`), PostgreSQL 16 + `pgvector 0.8.6`, Redis 7, BullMQ, Socket.IO 4.8, Zod, Pino, Argon2id, `jose` |
| Worker | Node.js 22, BullMQ, pure `pg.Pool` repositories, Nodemailer (Mailpit) |
| AI Service | Python 3.12 (`uv`), FastAPI, Pydantic v2, LangGraph 1.3.5, `mcp` 1.30.0 (`FastMCP` + `ClientSession`), Ollama (`qwen3:4b`), CPU `sentence-transformers/all-MiniLM-L6-v2`, Ruff, Pytest |
| Testing | Vitest, Supertest, React Testing Library, Playwright (real Chrome) |
| Observability | Built-in Prometheus `/metrics`, optional Prometheus v3.2.1 & OpenTelemetry Collector |

---

## Desktop Screenshots

| Overview Dashboard | Service Monitoring |
| --- | --- |
| ![Overview Dark](docs/screenshots/phase-3c/01-overview-dark.png) | ![Monitoring Dark](docs/screenshots/phase-4c1/01-monitoring-dark.png) |

| Live Logs | Application Metrics |
| --- | --- |
| ![Live Logs Dark](docs/screenshots/phase-5/01-live-logs-dark.png) | ![Metrics Dark](docs/screenshots/phase-6/01-metrics-dashboard-dark.png) |

| Incident Timeline | AI Investigation (RAG) |
| --- | --- |
| ![Incident Timeline](docs/screenshots/phase-7/04-incident-detail-timeline-dark.png) | ![RAG Investigation](docs/screenshots/phase-9b/02-rag-investigation.png) |

| Knowledge Base | Conversational AI Assistant |
| --- | --- |
| ![Knowledge Base](docs/screenshots/phase-9b/01-knowledge-base.png) | ![AI Assistant Dark](docs/screenshots/phase-12/02-assistant-conversation-dark.png) |

| Notification Center | Notification Preferences |
| --- | --- |
| ![Notifications Dark](docs/screenshots/phase-13/01-notifications-center-dark.png) | ![Notification Preferences Light](docs/screenshots/phase-13/02-notification-preferences-light.png) |

---

## Repository Structure

```text
apps/
  api/          # Express API, Prisma schema (11 migrations), Socket.IO, internal MCP gateway
  worker/       # BullMQ workers (health probing, incidents, notifications, email outbox)
  web/          # React 19 + Vite desktop SPA
  ai-service/   # Python 3.12 (uv) FastAPI + LangGraph + FastMCP + CPU MiniLM
packages/
  shared-types/ # Shared TypeScript DTOs & enums
  validation/   # Shared Zod schemas
  monitoring/   # SSRF-safe DNS-pinned HTTP probe engine & health state machine
examples/
  demo-service/     # Standalone demo target, log producer, metrics reporter
  knowledge-base/   # 12 sample runbooks + 24-query evaluation dataset
infrastructure/
  docker/           # docker-compose.yml (core, mail, observability profiles)
  prometheus/       # Optional prometheus.yml
  otel-collector/   # Optional otel-collector-config.yaml
docs/
  architecture/     # System, monitoring, AI, knowledge, MCP, observability docs
  portfolio/        # Overview, resume bullets, interview guide, demo script, checklist
  screenshots/      # Real Chrome captures across phases
scripts/            # Health check, E2E harness, AI runner, knowledge seed/eval
tests/e2e/          # 5 Playwright E2E lifecycle specs
```

---

## Local Setup & Commands

### Prerequisites
- Node.js 22 LTS & npm 10+
- Docker Desktop (WSL2 on Windows)
- `uv` (manages Python 3.12 in `apps/ai-service`)
- Ollama with `qwen3:4b` (`ollama pull qwen3:4b`)

### Quick Start

```powershell
# 1. Environment config (fill in local secrets; never commit .env)
Copy-Item .env.example .env

# 2. Install JS/TS & Python dependencies
npm install
uv sync --project apps/ai-service

# 3. Start core infrastructure & optional Mailpit
npm run infra:up
npm run mail:up

# 4. Deploy database migrations & generate Prisma client
npm run db:deploy
npm run db:generate

# 5. Start API, Worker, Web, and FastAPI AI service
npm run dev:all

# 6. Verify all services
npm run health
```

### Optional Observability Profile

```powershell
docker compose --env-file .env -f infrastructure/docker/docker-compose.yml --profile observability up -d
```

### Local Service URLs

| Service | URL |
| --- | --- |
| Web Frontend | `http://127.0.0.1:5174` |
| Express API | `http://127.0.0.1:4100` (`/healthz`, `/readyz`, `/metrics`) |
| FastAPI AI Service | `http://127.0.0.1:8100` (default in `.env.example`; override with `AI_SERVICE_PORT`, e.g., `8101`) |
| PostgreSQL (`pgvector`) | `127.0.0.1:5434` (`tracepilot_dev` / `tracepilot_test`) |
| Redis | `127.0.0.1:6380` |
| Mailpit (SMTP / UI) | `127.0.0.1:1025` / `http://127.0.0.1:8025` |
| Ollama | `http://127.0.0.1:11434` (`qwen3:4b`) |
| Prometheus (optional) | `http://127.0.0.1:9090` |

### Shutdown (Preserving Data)

```powershell
npm run infra:down
npm run mail:down
# Never run `docker compose down -v` unless you intentionally want to wipe all local data.
```

---

## Verified Test Results & Performance

- `npm run db:status`: **11 migrations — Database schema is up to date**
- `npm run typecheck`, `npm run lint` (`0` errors, `0` warnings), `npm run build` (Vite **`10.73s`**), `npm run format:check` (**Pass**)
- `npm run lint:ai`: **0 errors**; `npm run test:ai`: **38/38 passed**
- Backend integration suites (real PG/Redis `tracepilot_test`, run sequentially): **13/13 suites passed** (`notifications`, `assistant`, `mcp`, `investigations`, `knowledge`, `incidents`, `metrics`, `logs`, `monitoring`, `realtime`, `workspaces`, `auth`, `rbac`)
- Frontend unit tests (`--maxWorkers=1`): **13/13 files, 51/51 passed**
- Playwright E2E (`E2E_SKIP_SCREENSHOTS=1`): **5/5 specs verified passing** (Phase 10 run)
- Measured API footprint via `GET /metrics`: **`149.8 MB` RSS**, **`52.1 MB` heap used**
- Cold CPU MiniLM hybrid RAG (`search_knowledge_base`): **`18,663 ms`**, returning real **`K001`** citation; warm semantic search: ~**`41–85 ms`**
- Live local `qwen3:4b` LangGraph investigation: **`40.4s`**, `retries: 0`; live 2-turn chat: **`27.5s` / `17.0s`**

---

## Known Limitations & Dependency Audit Notes

- **Local LLM variability:** Small quantized local models (`qwen3:4b`) occasionally echo short prompts under JSON schema mode; a bounded `ECHOED_QUESTION` retry guard is enabled in `assistant_workflow.py`.
- **Cold RAG latency:** First CPU MiniLM embedding call takes ~18–20s to load weights; `EMBEDDING_WARMUP_ON_STARTUP=true` can pre-warm it in dev.
- **Knowledge Base:** Supports Markdown and UTF-8 text only (no PDF ingestion yet); exact `pgvector` scan (no HNSW index yet).
- **Dependency audits (official registries, no forced upgrades):**
  - **npm production (`--omit=dev`):** **9 vulnerabilities (4 moderate, 5 high)** in transitive/pinned packages (`cron-parser`/`bullmq` moderate, `semver` moderate, `uuid` moderate, `effect`/`@prisma/config`/`prisma`/`mysql2` high — PostgreSQL is used, not MySQL — and `zod` high requiring breaking v4 upgrade).
  - **npm full (including dev/test tooling):** **16 vulnerabilities (5 moderate, 9 high, 2 critical)** — additional 7 advisories are dev-only (`tinypool`, `vitest`/`@vitest/mocker`, `parse5`/`jsdom`, `playwright`).
  - **Python (`pip-audit --no-deps --disable-pip`):** **9 vulnerabilities across 3 transitive packages** (`httpcore2==2.3.0`, `httpx2==2.3.0`, `setuptools==78.1.0`); `0` direct vulnerabilities in `fastapi`, `langgraph`, `mcp`, `pydantic`, `sentence-transformers`, `torch`, `uvicorn`, `pyjwt`, or `cryptography`.
- **Scope:** Desktop-focused observability platform running locally; not intended as a drop-in hosted enterprise SaaS replacement.

---

## Development Approach

TracePilot AI was developed with extensive AI assistance using Antigravity CLI, including code generation, debugging, testing, and documentation.

The project was built as a practical exploration of backend engineering, application observability, RAG, LangGraph, MCP, and local AI-powered incident investigation.

Development involved iterative requirements refinement, manual functional testing, and validation of application workflows.

---

## License Recommendation

No license file is committed yet. For an open-source portfolio project, **MIT** (permissive) or **Apache-2.0** (permissive with patent grant) are recommended.

---

## Troubleshooting

- **API/Web unreachable after reboot:** Start Docker Desktop, run `npm run infra:up`, `npm run mail:up`, and `npm run dev:all`, then verify with `npm run health`.
- **Playwright parallel contention on Windows:** Run frontend tests single-worker (`node node_modules/vitest/vitest.mjs run --root apps/web --maxWorkers=1`) and E2E specs sequentially if CPU is busy.
- **Documentation & Portfolio:** See [PROJECT_HANDOFF.md](PROJECT_HANDOFF.md), [docs/development/progress.md](docs/development/progress.md), [docs/portfolio/](docs/portfolio/PROJECT_OVERVIEW.md), [docs/learning/](docs/learning/00-LEARNING-ROADMAP.md), and [docs/testing/final-defect-resolution-report.md](docs/testing/final-defect-resolution-report.md).



## Development Approach

TracePilot AI was developed with extensive AI assistance
using Antigravity CLI, including code generation,
debugging, testing, and documentation.

The project was built as a practical exploration of
backend engineering, application observability, RAG,
LangGraph, MCP, and local AI-powered incident investigation.

Development involved iterative requirements refinement,
manual functional testing, and validation of application
workflows.
