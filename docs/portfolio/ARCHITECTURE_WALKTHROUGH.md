# Architecture Walkthrough — TracePilot AI

## Monorepo Layout
- `apps/api`: Express REST API, Socket.IO realtime server, Prisma ORM (11 migrations), internal `/api/v1/internal/mcp` gateway, Prometheus `/metrics`.
- `apps/worker`: Standalone BullMQ processor using pure `pg.Pool` repositories for scheduled health probing, incident evaluation, auto-incident notifications, and transactional email outbox delivery.
- `apps/web`: React 19 + Vite SPA with TanStack Query server state, Zustand UI state, React Hook Form + Zod, Recharts, and Tailwind CSS 4.
- `apps/ai-service`: Isolated Python 3.12 (`uv`) FastAPI service hosting LangGraph workflows (`lg-v1.1.0`, `lg-chat-v1.0.0`), official `FastMCP` read-only server/client, Ollama provider (`semaphore=1`), and CPU MiniLM embeddings.
- `packages/*`: Shared types (`@tracepilot/shared-types`), Zod validation (`@tracepilot/validation`), and SSRF-safe HTTP probe engine (`@tracepilot/monitoring`).

## Request & Data Isolation Model
- **External User API:** `Authorization: Bearer <jwt>` → `requireVerifiedEmail` → `requireWorkspaceAccess` → `requirePermission(...)` → scoped repository queries (`where: { workspaceId, projectId, environmentId }`).
- **Internal AI/MCP API:** Constant-time `X-Internal-Service-Token` + trusted scope headers (`X-Workspace-Id`, `X-Project-Id`, `X-Environment-Id`).
- **Database Integrity:** Compound foreign keys and unique dedupe indexes protect tenant boundaries and prevent duplicate alerts/logs/metrics.
