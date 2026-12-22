# Local Setup Guide (Windows PowerShell)

This guide covers first-time setup, running services locally, verifying health checks, running tests, and troubleshooting on Windows 11 with PowerShell.

---

## 1. Prerequisites

- **Node.js:** `22.x` (`node --version`)
- **npm:** `10+` (`npm --version`)
- **uv:** installed and on `PATH` (`uv --version`) with **Python 3.12** (`uv python install 3.12`)
- **Docker Desktop:** running with WSL2 backend (`docker info`)
- **Ollama (optional in Phase 1):** installed locally (`ollama list`)

### Isolated Ports (Avoids Conflicts with Other Local Projects)

| Service | Default Host URL / Port | Notes |
| --- | --- | --- |
| Web Frontend (`apps/web`) | `http://127.0.0.1:5174` | Vite dev server |
| Express API (`apps/api`) | `http://127.0.0.1:4100` | `/healthz`, `/readyz`, `/api/v1/*` |
| FastAPI (`apps/ai-service`) | `http://127.0.0.1:8100` | `/healthz`, `/readyz`, `/docs` |
| PostgreSQL (`pgvector:pg16`) | `127.0.0.1:5434` | Docker internal `5432` (avoids `5432`/`5433` conflicts) |
| Redis (`redis:7-alpine`) | `127.0.0.1:6380` | Docker internal `6379` |
| Mailpit SMTP (`mail` profile) | `127.0.0.1:1025` | Local-only SMTP sink (no external email delivery) |
| Mailpit Web UI (`mail` profile) | `http://127.0.0.1:8025` | Local inbox & Mailpit API (`/api/v1/*`) |
| Demo Service (`examples/demo-service`) | `http://127.0.0.1:4200` | Loopback-only target (`healthy` / `unhealthy` / `slow`) |
| Ollama (host runtime) | `http://127.0.0.1:11434` | Optional status probe |

> **Port Note:** On this workstation, port `5432` belongs to AI Support Desk and port `5433` belongs to AgentFlow. TracePilot AI uses `127.0.0.1:5434` exclusively (`tracepilot_dev` and isolated `tracepilot_test`).

Docker Compose project name is `tracepilot` (`tracepilot-postgres`, `tracepilot-redis`, optional `tracepilot-mailpit` under profile `mail`, `tracepilot_net`, `tracepilot_pgdata`, `tracepilot_redisdata`).

---

## 2. First-Time Installation

From the repository root (`D:\TracePilot AI`):

```powershell
# 1. Install JS/TS workspace dependencies
npm install

# 2. Create local .env from template if missing (replace placeholder passwords)
if (-not (Test-Path .env)) { Copy-Item .env.example .env }

# 3. Install Python 3.12 AI service dependencies with uv
Push-Location "apps\ai-service"
uv python pin 3.12
uv sync
Pop-Location
```

> **Security:** Never commit `.env`. Generate strong random values for `POSTGRES_PASSWORD` and future secret placeholders before moving beyond local development.

---

## 3. Starting Infrastructure (PostgreSQL + pgvector & Redis)

Ensure **Docker Desktop** is open and running, then:

```powershell
npm run infra:up
npm run infra:status
```

Verify PostgreSQL, `pgvector`, and Redis directly:

```powershell
docker exec tracepilot-postgres psql -U tracepilot_user -d tracepilot_dev -c "SELECT 1;"
docker exec tracepilot-postgres psql -U tracepilot_user -d tracepilot_dev -c "SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';"
docker exec tracepilot-redis redis-cli ping
```

Start the optional local **Mailpit** SMTP server and Web UI (required for Phase 2D email verification and password reset):

```powershell
npm run mail:up
npm run mail:status

# Local inbox Web UI: http://127.0.0.1:8025
# Stop Mailpit without removing data:
npm run mail:down
```

---

## 4. Starting Applications

```powershell
# Start API + Worker + Web together
npm run dev

# Start API + Worker + Web + FastAPI together
npm run dev:all

# Or run individually in separate terminals:
npm run dev:api
npm run dev:worker
npm run dev:web
npm run dev:ai
```

---

## 5. Health Checks & Worker Smoke Test

```powershell
# Full stack health summary (nonzero exit code if required services fail)
npm run health

# Direct HTTP probes
Invoke-RestMethod http://127.0.0.1:4100/healthz
Invoke-RestMethod http://127.0.0.1:4100/readyz
Invoke-RestMethod http://127.0.0.1:8100/healthz
Invoke-RestMethod http://127.0.0.1:8100/readyz

# Worker smoke test (requires Redis + running worker)
npm run worker:smoke
```

Swagger docs for FastAPI: `http://127.0.0.1:8100/docs`

---

## 6. Database Commands (Prisma 7 + PostgreSQL)

```powershell
# Validate schema and regenerate Prisma Client
npm run db:validate
npm run db:generate

# Check migration status and apply version-controlled migrations
npm run db:status
npm run db:deploy

# Seed idempotent development demo data (blocked when NODE_ENV=production)
npm run db:seed

# Run real PostgreSQL integration tests (targets isolated tracepilot_test DB)
npm run test:db

# Run real PostgreSQL + Redis auth & session integration tests (Phase 2B/2C)
npm run test:auth

# Run real PostgreSQL + Redis + Mailpit email verification & password reset tests (Phase 2D)
npm run test:email

# Run real PostgreSQL RBAC, last-admin concurrency & audit log tests (Phase 2E)
npm run test:rbac

# Run real PostgreSQL workspace, project, environment & isolation tests (Phase 2E)
npm run test:workspaces

# Run real PostgreSQL + Redis service monitoring & probe engine tests (Phase 4A)
npm run test:monitoring

# Run real PostgreSQL + Redis + BullMQ scheduler, statistics & retention tests (Phase 4B)
npm run test:scheduler

# Inspect live background monitoring scheduler, worker heartbeats & queue counts
npm run monitoring:status

# Start standalone local demo monitoring target (http://127.0.0.1:4200)
npm run demo:healthy
npm run demo:unhealthy
npm run demo:slow

# Run frontend unit & component tests (Vitest + React Testing Library)
npm run test:web

# Run real browser authentication E2E tests (Playwright + local Chrome/Edge,
# isolated ports 4199/5199, isolated BullMQ prefix/queue, tracepilot_test DB & Mailpit)
npm run test:e2e

# Create new migration during development
npm run db:migrate

# Open local-only Prisma Studio (bound to 127.0.0.1:5555)
npm run db:studio
```

---

## 7. Running Quality Checks & Tests

```powershell
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build

# Python AI service checks
npm run lint:ai
npm run test:ai
```

---

## 8. Stopping Applications & Infrastructure

- Press `Ctrl+C` in each running dev terminal (API and Worker shut down gracefully).
- Stop Docker containers without removing volumes:

```powershell
npm run mail:down
npm run infra:down
```

*(Never run `docker compose down -v` unless you intentionally want to wipe local PostgreSQL/Redis data.)*

---

## 9. Troubleshooting

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| Refresh cookie not sent during local dev | Mixing `localhost` and `127.0.0.1` across browser/API | Standardize on `http://127.0.0.1:5174` and `http://127.0.0.1:4100` |
| `failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine` | Docker Desktop is not running | Launch Docker Desktop and wait until the engine reports Running |
| `GET /readyz` returns `503` with `pgvector: down` | Existing Postgres volume initialized without extension | Run `CREATE EXTENSION IF NOT EXISTS vector;` inside `tracepilot_dev` |
| `Port 5174 / 4100 / 8100 / 5434 / 6380 / 1025 / 8025 in use` | Another local app holds the port | Update the corresponding port in `.env` and restart |
| Email tests fail connecting to `127.0.0.1:1025` or `8025` | Mailpit container is not running | Run `npm run mail:up` and confirm `npm run mail:status` reports `healthy` |
| `uv` picks wrong Python version | Global Python is `3.14` | Confirm `apps/ai-service/.python-version` contains `3.12` and run `uv sync` |
| FastAPI shows `ollama: unavailable` | Ollama desktop/server not running on `11434` | Expected when idle; core backend readiness stays `200 OK` |
| `npm run worker:smoke` times out | Redis or `apps/worker` is not running | Confirm `npm run infra:status` and run `npm run dev:worker` first |


## Phase 9A local knowledge base

Use Python 3.12 with the existing uv environment (`uv sync --project apps/ai-service`), and the cached CPU `sentence-transformers/all-MiniLM-L6-v2` model. Apply additive migrations with `npm run db:deploy`, generate the Prisma client, and use the configured FastAPI port. Explicit demo ingestion, retrieval, evaluation and readiness commands are in [Knowledge Base API](../api/knowledge-base.md). No demo runbooks are populated automatically.

## Phase 9B local demonstration

Navigate to the selected demonstration workspace's Knowledge Base from the Intelligence sidebar. If the Phase 9A demo corpus has already been indexed, reuse it. Otherwise use the explicitly authorized `npm run knowledge:seed` workflow documented in the Knowledge Base API. Search for PostgreSQL pool exhaustion, inspect the version and indexed chunks, then open the Orders API incident and request an AI investigation. Inspect K-source references in the completed analysis; these are saved historical excerpts. If the embedding service is unavailable, the investigation can still use incident evidence. Model inference remains local through the configured FastAPI and Ollama endpoints.
