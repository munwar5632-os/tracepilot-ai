# GEMINI.md — TracePilot AI Session Context

This file provides concise startup context for Gemini and AI coding sessions working in this repository.

## Authoritative Engineering Guide

**Always read [AGENTS.md](AGENTS.md) first.** It is the single source of truth for:
- Architecture and module boundaries
- TypeScript, React, Python, and Prisma coding standards
- Security rules (SSRF, RBAC, workspace isolation, redaction, AI/MCP safety)
- Testing and truthfulness requirements
- The mandatory 10-step phase-by-phase workflow

Do not duplicate or override `AGENTS.md` rules here.

## Quick Project Context

- **Project:** TracePilot AI — local-first AI-powered application monitoring, observability, and incident investigation platform.
- **Root Path:** Use the repository root directly (do not create nested `tracepilot-ai/` folders).
- **Environment:** Windows 11, PowerShell, WSL2, Docker Desktop, 16 GB RAM, RTX 2050 (4 GB VRAM), Ollama (`qwen3:4b`).
- **Python Note:** Host `PATH` may resolve to Python 3.14; `apps/ai-service` targets **Python 3.12** managed via `uv`.
- **Current Phase:** Check [docs/development/progress.md](docs/development/progress.md) before doing any work.

## Key Documentation Pointers

- [README.md](README.md) — Overview, stack, layout, status
- [docs/development/roadmap.md](docs/development/roadmap.md) — Phase scopes & acceptance criteria
- [docs/development/progress.md](docs/development/progress.md) — Completed/pending phases & verification log
- [docs/architecture/system-architecture.md](docs/architecture/system-architecture.md) — System design & protocols
- [docs/architecture/monitoring-flow.md](docs/architecture/monitoring-flow.md) — Health, logs, metrics, incidents
- [docs/architecture/ai-investigation-flow.md](docs/architecture/ai-investigation-flow.md) — LangGraph, MCP, RAG, safety
- [docs/database/database-design.md](docs/database/database-design.md) — Schema, indexes, retention
- [docs/api/api-contracts.md](docs/api/api-contracts.md) — REST & WebSocket contracts
- [docs/development/ui-design.md](docs/development/ui-design.md) — Design system & pages
- [docs/testing/testing-strategy.md](docs/testing/testing-strategy.md) — Test layers & AI eval
- [docs/decisions/README.md](docs/decisions/README.md) — Architecture Decision Records (ADRs)

## Session Startup Reminder

1. Read `AGENTS.md` and `docs/development/progress.md`.
2. Inspect the workspace before editing.
3. Only implement the exact phase requested by the user.
4. Keep changes local, never push automatically, and verify every claim before reporting.
