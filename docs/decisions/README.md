# Architecture Decision Records (ADRs)

This directory documents significant architectural, technology, security, and hardware-trade-off decisions made for TracePilot AI.

| ADR | Title | Status |
| --- | --- | --- |
| [ADR-0001](0001-modular-monorepo-architecture.md) | Modular Monorepo with Minimal Runtime Services | Accepted |
| [ADR-0002](0002-postgresql-with-pgvector.md) | Unified PostgreSQL + pgvector Datastore | Accepted |
| [ADR-0003](0003-redis-and-bullmq-background-workers.md) | Redis and BullMQ for Background Jobs & Real-Time Events | Accepted |
| [ADR-0004](0004-python-fastapi-langgraph-ai-service.md) | Independent Python 3.12 FastAPI + LangGraph AI Service | Accepted |
| [ADR-0005](0005-local-llm-ollama-and-cpu-embeddings.md) | Local Ollama (`qwen3:4b`) with CPU-Offloaded Embeddings | Accepted |
| [ADR-0006](0006-mcp-read-only-agent-boundary.md) | Strictly Read-Only MCP Tools & Human Approval Gate | Accepted |
| [ADR-0007](0007-auth-rbac-and-workspace-isolation.md) | JWT + Rotating Refresh Tokens, RBAC & Workspace Isolation | Accepted |
| [ADR-0008](0008-local-first-docker-profiles-and-optional-ai.md) | Local-First Docker Compose Profiles & Optional AI | Accepted |

## ADR Template

When adding a new ADR, use `NNNN-short-kebab-title.md` with sections: **Status**, **Context**, **Decision**, **Alternatives Considered**, and **Consequences / Trade-offs**.
