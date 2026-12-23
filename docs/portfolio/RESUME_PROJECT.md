# Resume Project Entry — TracePilot AI

**TracePilot AI** | *Local-First AI Observability & Incident Investigation Platform*
`TypeScript · React 19 · Node.js · Express · Prisma · PostgreSQL (pgvector) · Redis · BullMQ · Socket.IO · Python 3.12 · FastAPI · LangGraph · MCP · Ollama`

- Architected a modular full-stack observability platform (Express API, BullMQ background worker, React 19 SPA, FastAPI AI service) engineered to run locally on a 16 GB RAM / 4 GB VRAM laptop with zero paid APIs.
- Implemented multi-tenant authentication and RBAC using Argon2id, HS256 JWTs, rotating `HttpOnly` refresh tokens with PostgreSQL `FOR UPDATE` replay-family revocation, and immutable audit logging across 11 additive Prisma migrations.
- Built an SSRF-safe, DNS-pinned HTTP/HTTPS monitoring engine, secret-redacted structured log ingestion, mergeable histogram metrics (`p50`/`p95`/`p99`), 7 deterministic incident rules, and real-time Socket.IO streaming.
- Engineered a workspace-isolated RAG pipeline (`pgvector(384)` + CPU `all-MiniLM-L6-v2` + hybrid RRF search) achieving 100% Hit@5 on a 24-query demo evaluation corpus with persisted `K`-series runbook snapshots.
- Developed typed **LangGraph** workflows and an official read-only **MCP** server/client (`mcp==1.30.0`, 7 tools) enforcing server-bound tenant scope headers, citation validation, secret redaction, and `MCP_TOOL_EXECUTED` audit trails.
- Built a desktop Conversational AI Assistant with safe React Markdown rendering, code blocks, clickable citations, and a Notification Center backed by a transactional BullMQ + Mailpit email outbox.
- Verified across 13 backend integration suites (real PostgreSQL/Redis), 50 frontend tests, 37 Python AI tests, 5 Playwright E2E specs, and live `qwen3:4b` investigations (`149.8 MB` API RSS, `10.73s` Vite build).
