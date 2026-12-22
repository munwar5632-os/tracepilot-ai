# System Architecture

## 1. Architectural Philosophy

TracePilot AI uses a **modular monorepo architecture** with clear runtime boundaries and **no premature microservices**. The design prioritizes:

- **Operational Simplicity:** A developer can run the entire core monitoring stack on a 16 GB RAM laptop with one Docker Compose command (or native Node + Python processes).
- **Decoupled Reliability:** Core observability (health checks, logs, metrics, incidents, alerts, dashboards) runs deterministically with zero dependency on Ollama or the AI service.
- **Strict Separation of Concerns:** Web presentation, HTTP/WebSocket API orchestration, asynchronous background jobs, and Python AI/ML workloads each live in their own focused runtime.
- **Defense in Depth:** Workspace isolation, SSRF validation, secret redaction, read-only MCP tool scoping, and no Docker socket exposure to AI components.

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    User["Developer / Operator Browser"]
    TargetApps["Authorized Monitored Apps & Demo Service"]

    subgraph Edge["Frontend Layer"]
        Web["apps/web (React + Vite + TS)"]
    end

    subgraph Core["Node.js Core Runtime"]
        API["apps/api (Express + Socket.IO + TS)"]
        Worker["apps/worker (BullMQ Jobs + TS)"]
    end

    subgraph Data["Data & Messaging Layer"]
        PG[("PostgreSQL + pgvector")]
        Redis[("Redis (Queues / PubSub / Rate Limits)")]
    end

    subgraph AI["Optional AI Profile"]
        AISvc["apps/ai-service (FastAPI + LangGraph + MCP)"]
        Ollama["Ollama Local LLM (qwen3:4b)"]
        Embed["all-MiniLM-L6-v2 (CPU Embeddings)"]
    end

    subgraph Obs["Optional Observability & Mail Profiles"]
        OTel["OpenTelemetry Collector"]
        Prom["Prometheus"]
        Mailpit["Mailpit Local SMTP"]
    end

    User -->|"HTTPS / REST + WS"| Web
    Web -->|"REST /api/v1"| API
    Web <-->|"Socket.IO (JWT Auth)"| API

    TargetApps -->|"POST /api/v1/ingest/logs & metrics (API Key)"| API
    TargetApps -.->|"OTLP (Optional)"| OTel
    Worker -->|"HTTP Health Probes (SSRF-Guarded)"| TargetApps

    API -->|"Prisma ORM"| PG
    API <-->|"BullMQ / PubSub / Limits"| Redis
    Worker -->|"Prisma ORM"| PG
    Worker <-->|"BullMQ / Event Publish"| Redis

    API -->|"Internal HTTP + Service Token"| AISvc
    AISvc -->|"Read-Only MCP over Internal API"| API
    AISvc -->|"pgvector Read/Write (AI Tables Only)"| PG
    AISvc -->|"Inference API"| Ollama
    AISvc -->|"In-Process CPU"| Embed

    Worker -.->|"SMTP (Optional)"| Mailpit
    Prom -.->|"Scrape /metrics (Optional)"| API
    OTel -.->|"Metrics / Traces (Optional)"| Prom
```

---

## 3. Component Responsibilities

| Component | Runtime | Primary Responsibilities | Explicit Non-Responsibilities |
| --- | --- | --- | --- |
| **`apps/web`** | React 18+, Vite, TypeScript | Dashboard UI, auth session flow, real-time log/incident views, charts, AI investigation panel, knowledge base upload, theme & accessibility | Direct DB access, holding server secrets, SSRF checks |
| **`apps/api`** | Node.js 22, Express, Socket.IO, TypeScript | Auth/RBAC, project/service CRUD, API-key log & metric ingestion, secret redaction, incident lifecycle API, internal read-only MCP endpoints, Socket.IO gateway, document upload handling, AI request proxying, audit logging | Long-running HTTP probes, heavy document chunking/embedding, LLM inference |
| **`apps/worker`** | Node.js 22, BullMQ, TypeScript | Scheduled HTTP health probes, availability calculation, incident threshold detection/deduplication/recovery, Redis-to-Socket.IO event publishing, email notifications, data retention cleanup | Handling end-user HTTP traffic, executing LLM reasoning |
| **`apps/ai-service`** | Python 3.12 (`uv`), FastAPI, LangGraph | Stateful incident investigation workflows, read-only MCP client execution, document parsing/chunking, CPU embedding generation (`all-MiniLM-L6-v2`), `pgvector` similarity retrieval, Ollama (`qwen3:4b`) prompting, evidence citation validation, follow-up Q&A | Modifying core operational DB tables, running shell commands, accessing Docker socket, probing external hosts directly |
| **`packages/shared-types`** | TypeScript | Shared DTOs, enums, role definitions, API response envelopes, WebSocket event payloads | Runtime side effects, framework imports |
| **`packages/validation`** | TypeScript, Zod | Shared validation schemas for auth, projects, services, ingestion, filters, and environment parsing | DB/ORM dependencies |
| **`PostgreSQL + pgvector`** | Docker (Core) | Single source of truth for relational entities, time-bounded logs/metrics, audit logs, and 384-dim document chunk embeddings | Replacing Redis for volatile queues or rate limiting |
| **`Redis`** | Docker (Core) | BullMQ job queues, repeatable health probe schedules, Socket.IO Redis adapter/PubSub bridge, sliding-window rate-limit state | Durable long-term business state |
| **`Ollama`** | Host or Optional Docker Profile | Local quantized LLM serving (`qwen3:4b`) for investigation synthesis and follow-up Q&A | Storing vector embeddings or serving core monitoring APIs |
| **`Prometheus` & `OTel Collector`** | Optional Docker Profile | Self-observability of TracePilot AI itself and optional OTLP ingestion experimentation | Mandatory dependency for core product usage |
| **`examples/demo-service`** | Optional Docker Profile / Local Node | Simulated microservice with controllable fault modes (healthy, slow latency, 500 spike, crash, memory leak) for local testing and demos | Mixing demo records with real monitored services |

---

## 4. Backend Modular Layout (`apps/api`)

```text
apps/api/src/
├── app.ts                    # Express app factory (no port bind for Supertest)
├── server.ts                 # HTTP + Socket.IO boot & graceful shutdown
├── core/
│   ├── config/               # Zod-validated env loader
│   ├── database/             # Prisma client lifecycle
│   ├── redis/                # ioredis & BullMQ queue producers
│   ├── logger/               # Pino logger + secret redaction config
│   ├── errors/               # AppError hierarchy & global error handler
│   ├── middleware/           # requestId, auth, rbac, rateLimit, cors, helmet
│   ├── security/             # SSRF guard, hashing, token helpers, encryption
│   └── realtime/             # Socket.IO auth, rooms, Redis event subscriber
├── modules/
│   ├── auth/                 # Register, login, refresh rotation, reset, verify, sessions
│   ├── projects/             # Workspaces/projects, members, RBAC, environments
│   ├── services/             # Authorized targets, API keys, dependency graph
│   ├── health/               # Health probe results, uptime queries
│   ├── logs/                 # Ingestion, redaction, search, retention config
│   ├── metrics/              # Metric ingestion, rollups, chart queries
│   ├── incidents/            # Detection config, lifecycle, timeline, notes
│   ├── investigations/       # AI run triggers, history, follow-up chat proxy
│   ├── knowledge-base/       # Document upload, metadata, embedding status
│   ├── notifications/        # In-app alerts, preferences, read state
│   ├── audit/                # Immutable audit trail
│   └── internal-mcp/         # Scoped read-only endpoints consumed by ai-service
└── jobs/                     # Queue producer helpers (delegates execution to apps/worker)
```

---

## 5. Communication Protocols & Data Flow

| Source → Target | Protocol | Auth Mechanism | Notes |
| --- | --- | --- | --- |
| `apps/web` → `apps/api` | HTTP/JSON REST (`/api/v1`) | JWT Bearer (access) + `HttpOnly` refresh cookie | Versioned contracts; standard error envelope |
| `apps/web` ↔ `apps/api` | WebSocket (Socket.IO) | JWT handshake auth + project room authorization | Live logs, health updates, incident events, AI progress |
| Monitored App → `apps/api` | HTTP/JSON REST (`/api/v1/ingest/*`) | Hashed `X-API-Key` scoped to `serviceId` + `projectId` | High-limit rate limiter; redacts secrets before storage |
| `apps/worker` → Monitored App | HTTP/HTTPS `GET` / `HEAD` | Target-specific optional header (encrypted at rest) | SSRF-guarded, DNS-pinned, bounded timeout & body size |
| `apps/api` → `apps/worker` | Redis (BullMQ queues) | Redis auth (private Docker network) | Idempotent jobs with retries & dead-letter queue |
| `apps/worker` → `apps/api` | Redis Pub/Sub (`events:*`) | Private Redis channel | Triggers real-time Socket.IO room broadcasts |
| `apps/api` → `apps/ai-service` | HTTP/JSON (internal) | `X-Internal-Service-Token` + `X-Correlation-Id` | Time-bounded; graceful fallback if AI is offline |
| `apps/ai-service` → `apps/api` | HTTP/JSON (MCP read-only tools) | `X-Internal-Service-Token` + explicit `projectId` | Enforces same RBAC/tenant isolation as core API |
| `apps/ai-service` → `Ollama` | HTTP/JSON (or NDJSON stream) | Local loopback / internal network | `qwen3:4b`, `keep_alive=5m`, `num_ctx=4096` |

---

## 6. Failure Handling & Graceful Degradation

1. **Ollama / AI Service Unavailable:**
   - `/api/v1/health` reports `aiService: "degraded"` while `overall: "ok"` (or `"degraded"` clearly distinguished from core DB failure).
   - Incident detection, dashboards, live logs, and notifications continue uninterrupted.
   - Investigation requests return `503 Service Unavailable` with clear UI banner: *"AI investigation is currently unavailable — core monitoring remains active."*
   - Pending embedding jobs stay queued in BullMQ with bounded retries and never block document metadata creation or monitoring.
2. **PostgreSQL Transient Failure:**
   - Readiness probe (`/readyz`) returns `503`.
   - Prisma uses bounded pool timeouts; worker jobs retry with exponential backoff + jitter and transition to failed/DLQ state if exhausted.
3. **Redis Unavailable:**
   - Readiness probe flags Redis degraded.
   - API fails closed on rate-limited endpoints or falls back to in-memory short-window safety limit only if explicitly configured; background polling pauses safely without corrupting state.
4. **Slow or Failing Monitored Target:**
   - Worker aborts after `HEALTH_CHECK_TIMEOUT_MS` (default 5s), records timeout/error status without blocking sibling probes, and respects bounded concurrency.
5. **Graceful Shutdown:**
   - On `SIGINT` / `SIGTERM`, `apps/api` stops accepting new HTTP connections, drains active requests, closes Socket.IO, disconnects Redis/Prisma.
   - `apps/worker` stops pulling new BullMQ jobs, waits up to `JOB_SHUTDOWN_TIMEOUT_MS` (15s) for in-flight jobs, then closes connections cleanly.

---

## 7. Hardware & Docker Compose Profile Strategy

To stay well inside **16 GB RAM and 4 GB VRAM**:

| Compose Profile | Containers | Approx. RAM Overhead | When Enabled |
| --- | --- | --- | --- |
| **Core (default)** | `postgres` (`pgvector/pgvector:pg16`), `redis` (`redis:7-alpine`) | ~400–700 MB | Always (API, Worker, Web can run natively in dev for fast HMR) |
| **`app`** | `api`, `worker`, `web` | ~500–900 MB | Full containerized smoke test |
| **`ai`** | `ai-service` (Python 3.12 + CPU embeddings) | ~700–1,400 MB | Local AI investigation (connects to host Ollama) |
| **`observability`** | `prometheus`, `otel-collector` | ~250–500 MB | Metrics scraping & OTel testing |
| **`mail`** | `mailpit` | ~50–100 MB | Email verification / alert testing |
| **`demo`** | `demo-service` | ~80–150 MB | Local failure simulation & E2E tests |

> **Ollama Placement:** Running Ollama natively on Windows 11 (using the host NVIDIA RTX 2050 4 GB GPU driver) avoids WSL2/Docker GPU passthrough overhead and leaves more system RAM available for containers.
