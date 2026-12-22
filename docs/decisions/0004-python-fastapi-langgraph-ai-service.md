# ADR-0004: Independent Python 3.12 FastAPI + LangGraph AI Service

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
The strongest ecosystem for agentic workflows (`LangGraph`), document parsing, embedding generation (`sentence-transformers`), MCP tooling, and AI evaluation is Python. Meanwhile, the host Windows environment currently exposes Python 3.14 on `PATH`, which frequently trails binary wheel/compatibility support in ML packages.

## Decision
Isolate AI/RAG/agent workloads in `apps/ai-service`:
- **Python 3.12** pinned and managed via **`uv`** (`pyproject.toml` + `uv.lock`).
- **FastAPI** + **Pydantic v2** for typed internal HTTP endpoints.
- **LangGraph** for explicit, stateful, step-bounded investigation workflows.
- Communicate with `apps/api` over authenticated internal HTTP (`X-Internal-Service-Token`).

## Alternatives Considered
- **Run LangGraph.js / ONNX embeddings directly inside Node.js:** Rejected. Weaker Python ML ecosystem, harder PDF/chunking/eval tooling, and couples CPU-heavy embedding inference to the API event loop.
- **Use global host Python 3.14:** Rejected. High risk of broken wheels or incompatibilities with PyTorch / `sentence-transformers` / `langgraph`.

## Consequences / Trade-offs
- **Pros:** Best-in-class AI tooling, clean crash/fault isolation (AI crash never takes down core monitoring), reproducible dependency locking via `uv`.
- **Cons:** Two runtimes/languages in the repo; DTO contracts must be kept synchronized between Zod (`packages/validation`) and Pydantic (`apps/ai-service`).
