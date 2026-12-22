# ADR-0001: Modular Monorepo with Minimal Runtime Services

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
TracePilot AI spans a React frontend, Node.js API, background job processor, and Python AI/ML investigation service. We need high engineering rigor and portfolio quality while keeping local development fast and memory-friendly on a 16 GB RAM Windows 11 workstation.

## Decision
Use a **single modular monorepo** managed by **npm workspaces** for JS/TS packages (`apps/web`, `apps/api`, `apps/worker`, `packages/shared-types`, `packages/validation`) and an **isolated `uv` Python 3.12 environment** in `apps/ai-service`.

Inside `apps/api`, organize business domains as feature-based modules (`routes`, `controller`, `service`, `repository`, `validation`, `types`, `test`) rather than splitting each domain into its own microservice.

## Alternatives Considered
- **Separate microservices (auth, logs, metrics, incidents, notifications):** Rejected. Massive RAM, Docker, network debugging, and deployment overhead with zero benefit at MVP/portfolio scale.
- **Polyrepo (separate Git repos per app):** Rejected. Harder to share Zod/TS contracts, run atomic PRs, and evaluate as a cohesive portfolio repository.

## Consequences / Trade-offs
- **Pros:** Shared contracts, single CI pipeline, easy local onboarding, low container overhead, clear path to extract a module later if real scale demands it.
- **Cons:** Requires discipline to enforce module boundaries inside `apps/api` (governed by `AGENTS.md` and linting).
