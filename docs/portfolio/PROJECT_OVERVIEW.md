# TracePilot AI — Project Overview

TracePilot AI is a **local-first, full-stack application monitoring, observability, and AI incident investigation platform** built to run entirely on a developer workstation (**Windows 11, 16 GB RAM, RTX 2050 4 GB VRAM**) with zero mandatory paid APIs.

## Core Capabilities
1. **Security-First Multi-Tenant Foundation:** Argon2id password hashing, JWT + rotating `HttpOnly` refresh tokens with reuse detection, RBAC (`ADMIN`, `DEVELOPER`, `VIEWER`), workspace/project/environment isolation, and immutable audit logs.
2. **Deterministic Observability:** SSRF-safe HTTP/HTTPS health checks, BullMQ scheduling, structured log ingestion with secret redaction, application metrics with mergeable histogram percentiles, real-time Socket.IO updates, and 7 deterministic incident rules.
3. **Evidence-Grounded AI Stack:** Local Ollama (`qwen3:4b`), CPU-offloaded `all-MiniLM-L6-v2` embeddings in `pgvector(384)`, hybrid RRF search, typed LangGraph workflows (`lg-v1.1.0` / `lg-chat-v1.0.0`), official read-only MCP server/client (`mcp==1.30.0`), and a desktop Conversational AI Assistant.
4. **Operational Readiness:** Persistent Notification Center, per-user alert preferences, transactional Mailpit/BullMQ email outbox, built-in Prometheus `/metrics`, and optional OpenTelemetry Collector profile.

## Key Engineering Outcomes
- **11 additive Prisma migrations** preserving all data across every development phase.
- **Zero AI dependency for core monitoring:** Health checks, logs, metrics, incidents, and notifications remain fully operational if Ollama or FastAPI stops.
- **Verified locally:** 13/13 backend integration suites, 12/12 frontend test files (50 tests), 37/37 Python AI tests, and 5/5 Playwright E2E lifecycle specs.
