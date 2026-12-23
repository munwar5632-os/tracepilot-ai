# 00 — Learning Roadmap: Becoming an AI Agent Engineer with TracePilot AI

Welcome! This learning track explains **every layer of TracePilot AI** using the actual implemented source code in this repository. It is written for a recent computer science graduate who knows basic JavaScript, React, and Python and wants to grow into an **AI Agent Engineer** who can build reliable, observable, secure systems.

---

## How to Use These Guides

Each guide links to real files in this repository, shows short excerpts from production code, explains *why* the code exists (separating documented ADRs from inferred rationale), describes failure modes, and ends with hands-on exercises and interview questions.

### Recommended Reading Order

| Stage | Guides | Goal |
| --- | --- | --- |
| **1. Foundations** | [01-PROJECT-FUNDAMENTALS.md](./01-PROJECT-FUNDAMENTALS.md), [02-MONOREPO-AND-FOLDER-STRUCTURE.md](./02-MONOREPO-AND-FOLDER-STRUCTURE.md), [03-TYPESCRIPT-FUNDAMENTALS.md](./03-TYPESCRIPT-FUNDAMENTALS.md) | Understand the problem, workspace layout, and shared type contracts. |
| **2. Core Full-Stack Web** | [04-REACT-FRONTEND.md](./04-REACT-FRONTEND.md), [05-NODE-EXPRESS-BACKEND.md](./05-NODE-EXPRESS-BACKEND.md), [06-AUTHENTICATION-AND-RBAC.md](./06-AUTHENTICATION-AND-RBAC.md), [07-POSTGRESQL-AND-PRISMA.md](./07-POSTGRESQL-AND-PRISMA.md) | Trace how browser requests authenticate, pass RBAC, and persist data safely. |
| **3. Monitoring & Real-Time** | [08-REDIS-AND-BULLMQ.md](./08-REDIS-AND-BULLMQ.md), [09-MONITORING-ENGINE.md](./09-MONITORING-ENGINE.md), [10-LOGS-AND-METRICS.md](./10-LOGS-AND-METRICS.md), [11-SOCKETIO-REALTIME.md](./11-SOCKETIO-REALTIME.md), [12-INCIDENT-MANAGEMENT.md](./12-INCIDENT-MANAGEMENT.md) | Learn how background workers probe targets, ingest telemetry, stream live updates, and detect incidents. |
| **4. AI Agent Engineering** | [13-PYTHON-AND-FASTAPI.md](./13-PYTHON-AND-FASTAPI.md), [14-OLLAMA-AND-LLM-INTEGRATION.md](./14-OLLAMA-AND-LLM-INTEGRATION.md), [15-EMBEDDINGS-AND-PGVECTOR.md](./15-EMBEDDINGS-AND-PGVECTOR.md), [16-RAG-AND-HYBRID-SEARCH.md](./16-RAG-AND-HYBRID-SEARCH.md), [17-LANGGRAPH-WORKFLOWS.md](./17-LANGGRAPH-WORKFLOWS.md), [18-MCP-SERVER-AND-CLIENT.md](./18-MCP-SERVER-AND-CLIENT.md), [19-CONVERSATIONAL-AI.md](./19-CONVERSATIONAL-AI.md) | Master local LLM orchestration, RAG, hybrid RRF search, LangGraph state machines, MCP read-only tools, and multi-turn memory. |
| **5. Operations & Interviews** | [20-DOCKER-AND-OBSERVABILITY.md](./20-DOCKER-AND-OBSERVABILITY.md), [21-TESTING-AND-DEBUGGING.md](./21-TESTING-AND-DEBUGGING.md), [22-SYSTEM-DESIGN-INTERVIEW.md](./22-SYSTEM-DESIGN-INTERVIEW.md) | Run containers, read metrics, write deterministic tests, and explain the full architecture in interviews. |

---

## The 9 End-to-End Lifecycles Covered

As you read the guides, trace each of these 9 complete paths from UI to database and back:

1. **User registration and login** — Covered in [06-AUTHENTICATION-AND-RBAC.md](./06-AUTHENTICATION-AND-RBAC.md) and [08-REDIS-AND-BULLMQ.md](./08-REDIS-AND-BULLMQ.md).
2. **Registering a monitored service** — Covered in [05-NODE-EXPRESS-BACKEND.md](./05-NODE-EXPRESS-BACKEND.md) and [09-MONITORING-ENGINE.md](./09-MONITORING-ENGINE.md).
3. **Detecting an application failure** — Covered in [09-MONITORING-ENGINE.md](./09-MONITORING-ENGINE.md).
4. **Sending a structured log** — Covered in [10-LOGS-AND-METRICS.md](./10-LOGS-AND-METRICS.md) and [11-SOCKETIO-REALTIME.md](./11-SOCKETIO-REALTIME.md).
5. **Triggering an incident** — Covered in [12-INCIDENT-MANAGEMENT.md](./12-INCIDENT-MANAGEMENT.md).
6. **Indexing a knowledge document** — Covered in [15-EMBEDDINGS-AND-PGVECTOR.md](./15-EMBEDDINGS-AND-PGVECTOR.md).
7. **Running an AI investigation** — Covered in [17-LANGGRAPH-WORKFLOWS.md](./17-LANGGRAPH-WORKFLOWS.md).
8. **Executing an MCP tool** — Covered in [18-MCP-SERVER-AND-CLIENT.md](./18-MCP-SERVER-AND-CLIENT.md).
9. **Answering a conversational follow-up** — Covered in [19-CONVERSATIONAL-AI.md](./19-CONVERSATIONAL-AI.md).

---

## Hardware & Local-First Ground Rules

TracePilot AI is designed to run completely locally on a **Windows 11 laptop (16 GB RAM, RTX 2050 4 GB VRAM)** with zero paid APIs:
- **LLM:** Ollama `qwen3:4b` (fits inside 4 GB VRAM with Q4 quantization).
- **Embeddings:** `sentence-transformers/all-MiniLM-L6-v2` (384 dims) pinned to **CPU** so it never evicts `qwen3:4b` from GPU memory.
- **Optional AI:** Core monitoring, logs, metrics, incidents, notifications, and the UI continue working even if FastAPI or Ollama are stopped.

---

## Study Tips for Exercises

- Do not just read code — run `npm run health` and inspect live requests in Chrome DevTools and Mailpit (`http://127.0.0.1:8025`).
- Read the ADRs in `docs/decisions/` alongside these guides to see explicit engineering trade-offs.
- Whenever a guide mentions a test suite, run it locally to watch real assertions execute against PostgreSQL and Redis.
