# 22 — System Design & AI Agent Engineering Interview Guide

This capstone guide brings the entire TracePilot AI architecture together so you can explain **design choices, failure modes, security boundaries, and real trade-offs** clearly in software engineering and AI Agent Engineer interviews.

---

## 30-Second Elevator Pitch

> *"TracePilot AI is a local-first application monitoring and AI incident investigation platform built as a modular monorepo: React 19 + Vite, Express + Socket.IO, BullMQ + Redis, PostgreSQL + `pgvector`, and a Python 3.12 FastAPI service running LangGraph, an official read-only MCP server (`mcp==1.30.0`), CPU `all-MiniLM-L6-v2` embeddings, and local Ollama `qwen3:4b`. Every core monitoring feature stays operational if AI is offline, and AI responses are grounded with validated `E-*`/`K-*` citations and zero write/SQL/shell permissions."*

---

## Complete System Architecture

```mermaid
flowchart TB
  subgraph Client["Browser"]
    WEB["React 19 + TanStack Query + SafeMarkdown"]
  end
  subgraph Core["Node.js Core Platform"]
    API["Express API + Socket.IO + Prometheus /metrics"]
    WRK["BullMQ Worker (Probes, Email, Incident Eval)"]
  end
  subgraph Data["Stateful Infrastructure (Docker)"]
    PG["PostgreSQL 16 + pgvector (11 migrations)"]
    RD["Redis 7 (BullMQ + Pub/Sub + Rate Limits)"]
    MP["Mailpit (SMTP :1025)"]
  end
  subgraph AI["Python 3.12 AI Plane (Optional)"]
    FA["FastAPI + LangGraph (Investigations & Chat)"]
    MCP["FastMCP Read-Only Server (7 tools)"]
    EMB["MiniLM-L6-v2 (CPU, 384 dims)"]
    OL["Ollama qwen3:4b (:11434)"]
  end

  WEB <-->|REST + JWT/CSRF + Socket.IO| API
  API --> PG
  API --> RD
  WRK --> PG
  WRK --> RD
  WRK --> MP
  API <-->|INTERNAL_SERVICE_TOKEN| FA
  FA --> MCP
  MCP -->|Trusted Scope| API
  FA --> EMB
  FA --> OL
```

---

## 10 Key Architectural Decisions to Quote

1. **Modular monolith over microservices** (`ADR-0001`): Low RAM footprint, shared `@tracepilot/*` packages, clear module boundaries.
2. **PostgreSQL + `pgvector` over separate vector DB** (`ADR-0002`): Atomic document/version/vector swaps and single-query tenant scoping.
3. **Redis + BullMQ + Transactional Outbox** (`ADR-0003`): Reliable retries, `noeviction`, and recovery after Redis downtime.
4. **Separate Python 3.12 AI service** (`ADR-0004`): Native PyTorch/LangGraph/MCP access with zero DB credentials.
5. **Ollama `qwen3:4b` + CPU MiniLM** (`ADR-0005`): Runs on 4 GB VRAM without evicting the LLM; concurrency capped at 1.
6. **Read-only MCP server with server-bound scope** (`ADR-0006`): Model cannot pass `workspaceId`, execute SQL/shell, or mutate infra.
7. **Defense-in-depth auth & RBAC** (`ADR-0007`): JWT + rotating refresh tokens with reuse detection + CSRF header + RBAC + tenant `WHERE` clauses.
8. **Optional AI & Docker profiles** (`ADR-0008`): Core monitoring never depends on FastAPI, Ollama, Mailpit, or Prometheus.
9. **Deterministic guardrails around small LLMs:** Pre-computed incident durations (`evidence-builder.ts`), `FOLLOW_UP` intent skipping MCP, heading-diverse hybrid RRF search, `ECHOED_QUESTION` retry guard.
10. **Strict citation & XSS safety:** Every `E-*`/`K-*` citation verified against real retrieved IDs; Markdown rendered purely as React elements (`SafeMarkdown.tsx`).

---

## Cross-Cutting Interview Questions

### System Design
- **Q:** *How would you scale TracePilot AI from 1 laptop to 10,000 monitored services?*  
  **A:** Run multiple stateless `apps/api` instances behind a load balancer (Socket.IO already uses Redis Pub/Sub!), shard `apps/worker` health-probe queues by region/hash, partition `log_entries` and `metric_intervals` by time, add read replicas for dashboards, and move embeddings/LLM inference to dedicated GPU workers behind the same `LLMProvider` abstraction.
- **Q:** *Walk me through what happens if a monitored service crashes while Ollama is stopped.*  
  **A:** `apps/worker` records consecutive probe failures, updates `services.status` to `DEGRADED`/`DOWN`, opens an `OPEN` incident atomically, creates `INCIDENT_CREATED` notifications + Mailpit email outbox, and broadcasts over Socket.IO. When the user clicks "Investigate", Express returns an explicit AI-unavailable state while all telemetry and alerts stay fully operational.

### AI Agent Engineering
- **Q:** *How do you prevent indirect prompt injection in an SRE AI agent?*  
  **A:** Treat logs, runbooks, and tool outputs as untrusted passive data inside clear prompt delimiters; expose strictly read-only MCP tools with server-bound tenant scopes; validate all output JSON and citations deterministically; never auto-execute remediation commands.
- **Q:** *How did you improve answer quality without switching to a larger paid model?*  
  **A:** By fixing engineering inputs around the 4B model: deterministic duration calculation, heading-diverse hybrid RRF retrieval, `FOLLOW_UP` intent routing preserving verbatim history, `ECHOED_QUESTION` retry handling, and forbidding fabricated OS commands like `Get-Service`.

### Security & Reliability
- **Q:** *Name 3 real bugs caught during testing and how you fixed them.*  
  **A:** (1) Double `JSON.stringify` in `logs.api.ts` breaking ingestion credential creation — fixed + regression test; (2) missing `INCIDENT_RESOLVED` notifications on auto-recovery in `incident-evaluator.ts` — fixed with `dedupeKey`; (3) broken startup warmup import (`app.knowledge.embeddings.embed_texts`) in `main.py` — fixed to `app.api.routes.knowledge.provider().encode`.

---

## Next Steps After Reading These Guides

1. Walk through all 9 lifecycles in the running app with Chrome DevTools open.
2. Pair these guides with `docs/portfolio/DEMO_SCRIPT.md` and `docs/portfolio/INTERVIEW_GUIDE.md` before interviews.
3. Practice diagramming the entire system from memory in 5 minutes using the Mermaid diagram above.
