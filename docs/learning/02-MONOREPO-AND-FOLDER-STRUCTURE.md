# 02 — Monorepo and Folder Structure

## What a Monorepo Is

A **monorepo** stores multiple related applications and shared libraries in a single Git repository. TracePilot AI uses **npm workspaces** for TypeScript/JavaScript packages and an isolated **`uv`-managed Python 3.12 project** for `apps/ai-service`.

---

## Why This Project Needs It

TracePilot shares exact data types, Zod schemas, SSRF checks, and HTTP probing logic across the API, worker, and frontend. A monorepo lets you change a validation rule once in `packages/validation/` and immediately catch mismatches via `npm run typecheck`.

- **Documented decision (`docs/decisions/0001-modular-monorepo-architecture.md`):** Modular monorepo avoiding premature microservices—4 deployable apps (`web`, `api`, `worker`, `ai-service`) plus 3 internal TS packages.

---

## Root Directory Map

```text
D:\TracePilot AI\
├── apps/
│   ├── web/              # React 19 + Vite SPA (@tracepilot/web)
│   ├── api/              # Express API + Socket.IO (@tracepilot/api)
│   ├── worker/           # BullMQ background processor (@tracepilot/worker)
│   └── ai-service/       # Python 3.12 FastAPI + LangGraph + MCP (uv)
├── packages/
│   ├── shared-types/     # Shared TS DTOs & enums (@tracepilot/shared-types)
│   ├── validation/       # Shared Zod schemas (@tracepilot/validation)
│   └── monitoring/       # SSRF target policy, HTTP probe, health state machine
├── examples/
│   └── demo-service/     # Local loopback target, log producer, metrics reporter
├── infrastructure/
│   ├── docker/           # docker-compose.yml + pgvector init SQL
│   ├── prometheus/       # prometheus.yml (optional observability profile)
│   └── otel-collector/   # otel-collector-config.yaml (optional profile)
├── scripts/              # Dev runners, health check, E2E harness, knowledge demo
├── tests/e2e/            # Playwright end-to-end specifications
└── docs/                 # Architecture, API, DB, ADRs, testing, portfolio, learning
```

---

## Actual Workspace Configuration (`package.json`)

From [package.json](file:///D:/TracePilot%20AI/package.json#L10-L17):

```json
  "workspaces": [
    "apps/web",
    "apps/api",
    "apps/worker",
    "packages/shared-types",
    "packages/validation",
    "packages/monitoring"
  ],
```

**Explanation:** Running `npm install` at the root links these six workspaces under one lockfile (`package-lock.json`). The build script compiles `shared-types`, `validation`, and `monitoring` **first** because `api`, `worker`, and `web` import their compiled outputs.

---

## Backend Feature-Module Pattern

Inside `apps/api/src/modules/`, TracePilot organizes 21 cohesive domain modules (`auth`, `workspaces`, `projects`, `environments`, `services`, `health-checks`, `logs`, `metrics`, `incidents`, `investigations`, `knowledge`, `mcp`, `assistant`, `notifications`, `audit`, etc.):

- **`*.routes.ts`** — Express routes, auth/RBAC middleware, validation wiring.
- **`*.controller.ts`** — HTTP parsing, calling services, formatting status codes.
- **`*.service.ts`** — Business rules, transactions, domain errors (no `req`/`res`!).
- **`*.repository.ts`** — Scoped SQL / Prisma queries.
- **`*.validation.ts`** — Zod schemas reusing `@tracepilot/validation`.

---

## What Happens When Build Order Breaks?

If you edit `packages/validation/src/knowledge.ts` and forget to rebuild `@tracepilot/validation`, `apps/api` or `apps/worker` running compiled `dist/` code will keep seeing the old schema until `npm run typecheck` or `npm run build` runs.

---

## Common Mistakes

1. **Importing directly across apps:** Never import `apps/api/src/...` from `apps/web/src/...`. Share types through `packages/shared-types` or `packages/validation`.
2. **Mixing Python deps into system Python:** Always invoke Python tools through `uv --directory apps/ai-service run ...` or `npm run test:ai` / `npm run lint:ai` so you hit Python 3.12 instead of a newer host Python (e.g., 3.14).
3. **Duplicating business logic in `apps/worker`:** Pure monitoring logic lives in `packages/monitoring/` so both `api` and `worker` share identical SSRF and state-machine rules.

---

## Practical Exercises

1. List all 6 npm workspaces from [package.json](file:///D:/TracePilot%20AI/package.json).
2. Inspect `packages/monitoring/src/index.ts` and name 3 modules exported to both `api` and `worker`.
3. Trace why `npm run build` builds `shared-types`, `validation`, and `monitoring` before `api`, `worker`, and `web`.

---

## Interview Questions & Answers

- **Beginner:** *What is the difference between `apps/` and `packages/`?*  
  **Answer:** `apps/` holds runnable services (browser UI, API server, background worker, AI service). `packages/` holds shared libraries imported by those apps.
- **Intermediate:** *Why use a modular monolith API instead of 10 separate microservices?*  
  **Answer:** It avoids network serialization overhead, distributed transactions, and heavy Docker RAM usage (crucial on a 16 GB laptop) while preserving clean module boundaries so any module can be extracted later if scale demands it.
- **Advanced:** *How do you keep TypeScript and Python contracts aligned in a polyglot monorepo?*  
  **Answer:** Define canonical JSON contracts in `docs/api/api-contracts.md`, validate JS/TS sides with Zod (`@tracepilot/validation`), mirror them in Pydantic v2 (`apps/ai-service/app/schemas/`), and verify both sides with integration tests.
