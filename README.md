# TracePilot AI

**AI-powered application monitoring, observability, and incident investigation platform.**

TracePilot AI helps engineering teams connect authorized applications, monitor service health, ingest structured logs and metrics, automatically detect and deduplicate incidents, and investigate failures using a bounded, evidence-grounded AI agent powered by local LLMs.

> **Project Status:** **Phase 14 — Final System Hardening, Observability & Release Readiness (Completed & Verified).**
> Full local-first platform verified across 14 phases: core monitoring, logs, metrics, deterministic incidents, workspace-isolated RAG (`pgvector(384)` + CPU `all-MiniLM-L6-v2`), typed **LangGraph** investigation & chat workflows, official read-only **MCP** server/client (`mcp==1.30.0`), desktop **AI Assistant**, **Notification Center + Mailpit**, built-in **Prometheus `/metrics`**, and optional **OpenTelemetry Collector** profile. See [docs/development/progress.md](docs/development/progress.md), [PROJECT_HANDOFF.md](PROJECT_HANDOFF.md), and [docs/architecture/observability.md](docs/architecture/observability.md).

---

## Problem Statement

Modern distributed applications fail in ways that scatter clues across health checks, structured logs, time-series metrics, deployment events, and internal runbooks. When an incident occurs, developers—especially small teams and solo builders—spend excessive time manually correlating signals:

- Checking which services degraded first and which dependencies were impacted.
- Searching across noisy, unindexed logs with missing correlation context.
- Switching between dashboards, alerts, and outdated troubleshooting markdown docs.
- Repeating the same diagnostic triage steps for recurring failure modes.
- Relying on expensive cloud observability platforms or paid LLM APIs that are impractical for local development and self-hosted environments.

## Proposed Solution

TracePilot AI unifies core observability primitives with a **local-first, safety-bounded AI investigation engine**:

1. **Reliable Core Monitoring (Zero AI Dependency):** HTTP health probing, structured log ingestion, metrics collection, real-time WebSocket streaming, threshold-based incident detection, deduplication, and recovery detection all operate deterministically even if the AI runtime (Ollama) is stopped.
2. **Evidence-Grounded Incident Investigation:** When an incident opens (or on user request), a LangGraph agent hosted in an isolated Python service queries strictly read-only MCP tools for incident context, logs, metrics, health history, and RAG-retrieved troubleshooting runbooks—then synthesizes probable root causes **with explicit evidence references, confidence/uncertainty statements, and recommended next steps**.
3. **Local-First & Hardware-Aware:** Engineered to run comfortably on a developer workstation (**Windows 11, 16 GB RAM, NVIDIA RTX 2050 4 GB VRAM**) using Ollama (`qwen3:4b`), CPU-offloaded `all-MiniLM-L6-v2` embeddings, a single PostgreSQL + `pgvector` database, Redis/BullMQ, and optional Docker Compose profiles for heavier observability components (Prometheus, OpenTelemetry Collector, Mailpit).
4. **Portfolio-Grade Engineering Discipline:** Strict workspace isolation, SSRF protection, secret redaction, immutable audit logging, refresh-token rotation, human-approval gates for future corrective actions, and automated testing + AI evaluation.

---

## Planned Features

| Area | Capabilities |
| --- | --- |
| **Authentication & Security** | Registration, login/logout, JWT access + rotating refresh tokens, password reset, email verification, RBAC (`ADMIN`, `DEVELOPER`, `VIEWER`), session management, audit logs |
| **Workspaces & Projects** | Multi-project support, member invitations/roles, environments (`development`, `staging`, `production`), strict workspace isolation |
| **Service Monitoring** | Authorized service registration, configurable HTTP health checks, SSRF protections, latency & uptime tracking, availability history, service dependency graph |
| **Structured Logging** | API-key-authenticated ingestion, real-time Socket.IO streaming, filtering, full-text search, cursor/offset pagination, correlation IDs, secret redaction, retention policies |
| **Metrics & Telemetry** | Request counts, error rates, latency percentiles (`p50`/`p95`/`p99`), CPU/memory where reported, availability curves, historical charts, Prometheus/OTel compatibility |
| **Incident Management** | Automatic threshold-based detection, severity classification, fingerprint deduplication, incident timeline, acknowledge/resolve lifecycle, automatic recovery detection |
| **AI Investigation & Agents** | LangGraph stateful workflow, strictly read-only MCP tools, bounded tool execution, tool execution audit trail, conversational follow-up, prompt-injection safeguards, explicit uncertainty, human-approval architecture for future actions |
| **RAG Knowledge Base** | Troubleshooting doc upload (Markdown/PDF/TXT), parsing, chunking, local `all-MiniLM-L6-v2` embeddings, `pgvector` cosine similarity search, inline source citations |
| **Notifications** | In-app notifications, optional email alerts (SMTP/Mailpit), per-project/per-user alert preferences |
| **Polished Developer UI** | Dark-first (plus light theme) interface inspired by Linear, Vercel, Grafana, Sentry, and Datadog — mint green brand accent, purple AI investigation accents, accessible components |

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** (`apps/web`) | React, TypeScript, Vite, Tailwind CSS, shadcn/ui, React Router, TanStack Query, Zustand, React Hook Form, Zod, Recharts, Lucide React, Socket.IO Client |
| **Main Backend** (`apps/api`) | Node.js (v22 LTS), Express.js, TypeScript, PostgreSQL, Prisma ORM, Redis, BullMQ, Socket.IO, Zod, Pino |
| **Background Worker** (`apps/worker`) | Node.js, TypeScript, BullMQ, Prisma ORM, Redis, Pino |
| **AI Service** (`apps/ai-service`) | Python 3.12 (pinned via `uv`), FastAPI, Pydantic, LangGraph, Ollama (`qwen3:4b`), Sentence Transformers (`all-MiniLM-L6-v2`), PostgreSQL `pgvector`, Model Context Protocol (MCP) |
| **Shared Packages** (`packages/*`) | `shared-types` (DTOs, enums, events), `validation` (Zod schemas), `monitoring` (SSRF target policy, DNS-pinned HTTP/HTTPS probe engine, health state machine) |
| **Observability** | OpenTelemetry, Prometheus, health/readiness probes, structured JSON logs |
| **Infrastructure** | Docker, Docker Compose (with optional profiles), GitHub Actions, npm workspaces (JS/TS), isolated `uv` environment (Python) |
| **Testing** | Vitest, Supertest, Pytest, Playwright, custom AI evaluation harness |

> *Note:* Exact dependency versions will be verified for compatibility and pinned when Phase 1 scaffolding begins. No paid APIs or mandatory cloud services are required.

---

## Repository Structure

```text
.
├── apps/
│   ├── web/                 # React + Vite SPA dashboard
│   ├── api/                 # Express modular monolith API + Socket.IO server
│   ├── worker/              # BullMQ background jobs (health checks, incidents, retention)
│   └── ai-service/          # Python 3.12 FastAPI + LangGraph + MCP + RAG service
├── packages/
│   ├── shared-types/        # Shared TypeScript interfaces, enums, WS event contracts
│   └── validation/          # Shared Zod validation schemas
├── infrastructure/
│   ├── docker/              # Dockerfiles & Compose configuration / profiles
│   ├── prometheus/          # Optional Prometheus scrape & rule configs
│   └── otel-collector/      # Optional OpenTelemetry Collector configs
├── docs/
│   ├── architecture/        # System, monitoring, and AI investigation architectures
│   ├── api/                 # Versioned REST API & WebSocket contracts
│   ├── database/            # Schema design, ER diagram, indexes, retention
│   ├── decisions/           # Architecture Decision Records (ADRs)
│   ├── development/         # Roadmap, UI design system, progress log
│   └── testing/             # Testing, simulation, and AI evaluation strategy
├── examples/
│   └── demo-service/        # Isolated sample target for local fault simulation
├── scripts/                 # Developer utility & verification scripts
├── tests/
│   └── e2e/                 # Playwright end-to-end test suite
├── .github/
│   └── workflows/           # CI workflows (lint, typecheck, test, build)
├── AGENTS.md                # Authoritative engineering guide & phase workflow rules
├── GEMINI.md                # Concise session context referencing AGENTS.md
├── .env.example             # Environment variable template (placeholders only)
└── .gitignore               # Node, Python, secrets, logs, DB, and model cache ignores
```

---

## Current Development Status

- **Phase 0 (Architecture & Documentation):** Completed
- **Phase 1 & 1.1 (Foundation & Live Infra Verification):** Completed & Verified
- **Phase 2A (PostgreSQL, Prisma 7.10.1, Schema & Migrations):** Completed & Verified
- **Phase 2B (Registration, Credential Auth & Auto Workspace Creation):** Completed & Verified
- **Phase 2C (JWT Access Tokens, Rotating Refresh Tokens & Sessions):** Completed & Verified
- **Phase 2D (Email Verification, Password Reset & Mailpit Outbox Delivery):** Completed & Verified (incl. worker-restart recovery & mid-transaction rollback tests)
- **Phase 2E (RBAC, Workspace Isolation, Workspaces, Members, Projects, Environments & Audit Logs):** Completed & Verified
- **Phase 3A (Frontend Foundation, Branding, App Shell, UI System & Live System Status):** Completed & Verified (7 real Chrome screenshots under `docs/screenshots/phase-3a/`)
- **Phase 3B (Authentication Interface & Complete Backend Integration):** Completed & Verified (12 screenshots under `docs/screenshots/phase-3b/`)
- **Phase 3C (Workspace, Project, Environment, Member & Audit Log Management UI):** Completed & Verified (**138** total tests passing incl. 2 real-Chrome Playwright E2E suites, 17 screenshots under `docs/screenshots/phase-3c/`, `0` Vite warnings, `0` dev-preview leaks in `dist/`)
- **Phase 4A (Service Registration, Monitoring Database Foundation & HTTP Health Check Engine):** Completed & Verified (`@tracepilot/monitoring`, `20261220120000_add_service_monitoring_foundation`, 10 monitoring API endpoints, `examples/demo-service` on `127.0.0.1:4200`, 159 tests passing)
- **Phase 4B (Continuous Background Monitoring, BullMQ Scheduling, Statistics & Retention):** Completed & Verified (BullMQ `5.81.6` Job Schedulers, `20261220140000_add_service_scheduling_and_windows`, `statistics`/`timeseries`/`latest-check` APIs, bounded retention, `npm run monitoring:status`, 169 tests passing)
- **Phase 4C–4C.2 (Real-Time Monitoring Dashboard, Socket.IO, Accuracy & Dialog Stabilization):** Completed & Verified
- **Phase 5 & 5.1 (Structured Log Ingestion, Secret Redaction, Real-Time Log Explorer & Stabilization):** Completed & Verified
- **Phase 6 (Application Metrics, Histogram Percentiles & Analytics Dashboard):** Completed & Verified
- **Phase 7 & 7.1 (Deterministic Incident Detection, 7 Built-in Rules, Real-Time Evidence & prod bundle fix):** Completed & Verified
- **Phase 8A & 8A.1 (Local LLM Investigation Backend, BullMQ Queue, Ollama `qwen3:4b` & Stabilization):** Completed & Verified
- **Phase 8B (Frontend AI Investigation UI, Citations & History):** Completed & Verified
- **Phase 9A (Knowledge Base Backend, `pgvector(384)`, CPU MiniLM Embeddings & Hybrid RRF Retrieval):** Completed & Verified
- **Phase 9B (Knowledge Base UI & RAG-Grounded Incident Investigations):** Completed & Verified
- **Phase 10 (LangGraph Agentic Investigation Workflow):** Implemented (`langgraph==1.3.5`, initial local Git commit created, `test:ai` **27/27**, live `qwen3:4b` LangGraph run `40,395 ms`, `test:investigations` **4/4**, `test:knowledge` **6/6**, `test:web` **48/48** single-worker, `lint:ai`/`typecheck`/`lint`/`build`/`format:check` exit **0**; restart API `4100` & FastAPI `8101` for final live `health` check).
- **Next Phase — Phase 11 (Read-Only MCP Tools, Notifications, Observability Profiles & Portfolio Polish):** Pending user approval
- See [docs/development/local-setup.md](docs/development/local-setup.md) for Windows PowerShell run commands, [docs/development/progress.md](docs/development/progress.md) for verification logs, and [PROJECT_HANDOFF.md](PROJECT_HANDOFF.md) for the complete handoff guide.

---

## Documentation Index

- **Engineering Guide:** [AGENTS.md](AGENTS.md) | [GEMINI.md](GEMINI.md)
- **Architecture:**
  - [System Architecture](docs/architecture/system-architecture.md)
  - [Authentication & Session Flow](docs/architecture/authentication-flow.md)
  - [Email Verification Flow](docs/architecture/email-verification-flow.md)
  - [Password Reset Flow](docs/architecture/password-reset-flow.md)
  - [Authorization & RBAC Flow](docs/architecture/authorization-flow.md)
  - [Workspace Isolation & Concurrency](docs/architecture/workspace-isolation.md)
  - [Frontend Architecture](docs/architecture/frontend-architecture.md)
  - [Frontend Authentication & Session Lifecycle](docs/architecture/frontend-authentication.md)
  - [Frontend Workspace & RBAC Architecture](docs/architecture/frontend-workspace-management.md)
  - [Monitoring & Incident Flow](docs/architecture/monitoring-flow.md)
  - [AI Investigation & Safety Flow](docs/architecture/ai-investigation-flow.md)
- **Database & API:**
  - [Database Design & ER Diagram](docs/database/database-design.md)
  - [API & WebSocket Contracts](docs/api/api-contracts.md)
  - [Authentication & Sessions API](docs/api/authentication.md)
  - [Workspaces, Members & Audit Logs API](docs/api/workspaces.md)
  - [Projects & Environments API](docs/api/projects.md)
- **Development & UI:**
  - [Phase-by-Phase Roadmap](docs/development/roadmap.md)
  - [UI Design System](docs/development/ui-design.md)
  - [Progress Tracker](docs/development/progress.md)
- **Testing:** [Testing & AI Evaluation Strategy](docs/testing/testing-strategy.md)
- **Architecture Decisions:** [ADRs](docs/decisions/README.md)

---

## Local Hardware Profile

Designed and tuned for constrained local workstations:

- **OS:** Windows 11 (PowerShell + WSL2 + Docker Desktop)
- **Memory:** 16 GB RAM
- **GPU:** NVIDIA RTX 2050 (4 GB VRAM)
- **LLM Runtime:** Ollama with `qwen3:4b` (fits comfortably inside 4 GB VRAM in quantized Q4 format; embeddings default to CPU to avoid GPU VRAM contention)
- **Optional Profiles:** Core stack (`postgres`, `redis`, `api`, `worker`, `web`) runs lightweight. AI (`ai-service`), observability (`prometheus`, `otel-collector`), and SMTP (`mailpit`) are enabled via opt-in Docker Compose profiles.

## License

To be selected before public open-source release (recommended: MIT or Apache-2.0).
