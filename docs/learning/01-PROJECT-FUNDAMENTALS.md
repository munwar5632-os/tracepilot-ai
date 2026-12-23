# 01 — Project Fundamentals

## What TracePilot AI Is

**TracePilot AI** is a local-first, AI-assisted application monitoring, observability, and incident investigation platform.

When a web service slows down or crashes, engineers usually have to jump between five different tools: uptime monitors, log viewers, latency charts, incident tickets, and markdown runbooks. TracePilot AI brings those telemetry signals into **one workspace-scoped platform**, then lets a bounded, read-only local AI workflow gather evidence and explain what happened **with citations**.

---

## Why This Project Needs Each Core Layer

| Layer | Technology | Why It Exists |
| --- | --- | --- |
| Frontend SPA | React 19 + Vite + TypeScript | Gives engineers a fast desktop UI for services, logs, metrics, incidents, runbooks, and AI chat. |
| API & Realtime | Express.js + Socket.IO | Authenticates users, enforces RBAC/isolation, persists data, and pushes live events to connected browsers. |
| Background Worker | Node.js + BullMQ + Redis | Runs scheduled health probes, email delivery, and incident evaluation without blocking HTTP requests. |
| Database | PostgreSQL 16 + `pgvector` | Stores relational multi-tenant data alongside 384-dim vector embeddings in one ACID database. |
| AI Service | Python 3.12 + FastAPI + LangGraph + MCP | Runs local LLM inference (`qwen3:4b`), CPU embeddings (`all-MiniLM-L6-v2`), LangGraph workflows, and read-only MCP tools. |

---

## Why Local-First? (Documented Decision)

- **Documented (`AGENTS.md`, ADR-0005, ADR-0008):** Zero mandatory paid services, zero cloud API keys, and optional AI so monitoring stays online even if Ollama or FastAPI stops.
- **Target hardware envelope:** Windows 11, 16 GB RAM, NVIDIA RTX 2050 (4 GB VRAM).
- **Inferred rationale:** Keeping embeddings on CPU (`EMBEDDING_DEVICE=cpu`) avoids constant model swapping between the embedding model and `qwen3:4b` on a 4 GB GPU.

---

## Key Architectural Diagram

```mermaid
flowchart LR
  Browser["React SPA (127.0.0.1:5174)"] -->|REST + Cookie/JWT| API["Express API (127.0.0.1:4100)"]
  Browser <-->|Socket.IO| API
  Demo["Monitored App (e.g. demo-service :4200)"] -->|POST /api/v1/ingest/*| API
  API --> PG["PostgreSQL + pgvector (:5434)"]
  API --> Redis["Redis (:6380)"]
  Worker["BullMQ Worker"] --> Redis
  Worker --> PG
  Worker -->|HTTP health probes| Demo
  Worker -->|SMTP :1025| Mailpit["Mailpit (:8025)"]
  API -->|Internal REST + X-Internal-Service-Token| AI["FastAPI AI Service (:8101)"]
  AI -->|Read-only MCP HTTP calls| API
  AI -->|Local inference| Ollama["Ollama qwen3:4b (:11434)"]
```

---

## Core Design Principles in Practice

1. **Workspace & Project Isolation:** Every query is scoped by `workspaceId` (and `projectId`/`environmentId` where applicable). Cross-tenant IDs return `404`/`403` without leaking existence.
2. **Evidence First, AI Second:** AI workflows **never invent metrics or logs**. Every claim must cite valid `E-*` (evidence) or `K-*` (knowledge chunk) IDs validated before returning to the user.
3. **Read-Only Agent Boundary:** The MCP server exposes **7 read-only tools** and zero write/SQL/shell/Docker capabilities (see ADR-0006).
4. **Graceful Degradation:** Stopping `apps/ai-service` or Ollama leaves health checks, logs, metrics, incident detection, notifications, and the dashboard 100% usable.

---

## Relevant Source Files

- `AGENTS.md` — Authoritative engineering guide and security rules.
- `README.md` — Setup instructions, URLs, and verified system summary.
- `apps/api/src/app.ts` — Express app composition and route mounting.
- `apps/worker/src/index.ts` — Standalone background worker bootstrap.
- `apps/ai-service/app/main.py` — FastAPI AI service entry point.
- `docs/decisions/` — 8 Architecture Decision Records (ADRs).

---

## What Happens When Components Fail?

- **PostgreSQL stops:** `GET /readyz` flips to degraded/down; API writes fail loudly with structured errors instead of faking success.
- **Redis stops:** Real-time Pub/Sub and BullMQ queues pause; the worker's durable email outbox sweeper retries pending deliveries once Redis returns.
- **FastAPI or Ollama stops:** `GET /healthz` and monitoring stay `UP`. AI investigations and Assistant return clear unavailable errors instead of hanging forever.

---

## Common Beginner Mistakes

1. **Putting AI directly on the monitoring critical path:** Never wait for an LLM before recording a health check or firing an incident alert.
2. **Mixing demo data with production monitoring:** TracePilot keeps demo targets in `examples/demo-service/` so synthetic outages stay isolated.
3. **Trusting LLM output without validation:** Small local models like `qwen3:4b` can hallucinate IDs, counts, or commands if you skip schema and citation verification.

---

## Practical Exercises

1. Run `npm run health` and compare each line in the terminal output to the Mermaid diagram above.
2. Open `docs/decisions/0008-local-first-docker-profiles-and-optional-ai.md` and list which Docker containers are in the default profile versus optional profiles.
3. Stop `apps/ai-service` briefly and verify `http://127.0.0.1:4100/healthz` still returns `200 OK` and logs still render in the UI.

---

## Interview Questions & Answers

- **Beginner:** *Why does TracePilot separate `apps/api` and `apps/worker`?*  
  **Answer:** So long-running jobs (scheduled health probes, SMTP email retries, incident evaluation windows) never block HTTP request latency or get killed by short request timeouts.
- **Intermediate:** *How do you keep a 4B local LLM useful without trusting it with dangerous actions?*  
  **Answer:** Give it strictly read-only MCP tools scoped by trusted server-side workspace IDs, validate outputs with Pydantic/Zod schemas, verify every cited evidence ID against real database records, and keep humans in the loop for remediation.
- **Advanced:** *What are the trade-offs of local-first vs. cloud-hosted LLM monitoring?*  
  **Answer:** Local-first gives zero API cost, data privacy, and offline determinism, at the expense of smaller context windows, slower CPU/small-GPU inference latency, and weaker zero-shot reasoning—which demands deterministic routing, bounded prompts, and strict citation checks.
