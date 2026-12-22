# ADR-0008: Local-First Docker Compose Profiles & Optional AI

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
Not every developer or reviewer cloning TracePilot AI will want to pull a multi-gigabyte LLM, start Prometheus, OpenTelemetry Collector, and Mailpit all at once — and on a 16 GB RAM laptop, running every optional component simultaneously adds unnecessary pressure.

## Decision
Structure `infrastructure/docker/docker-compose.yml` around a lightweight default core plus opt-in named profiles:
- **Default (always lightweight):** `postgres` (`pgvector/pgvector:pg16`), `redis` (`redis:7-alpine`).
- **`app`:** containerized `api`, `worker`, `web`.
- **`ai`:** `ai-service` (connects to native host Ollama).
- **`observability`:** `prometheus`, `otel-collector`.
- **`mail`:** `mailpit` (local SMTP test sink).
- **`demo`:** `examples/demo-service` (fault simulator).

Furthermore, treat **AI as strictly optional** at runtime: if `AI_SERVICE_ENABLED=false` or Ollama/`ai-service` is unreachable, all monitoring, logging, metrics, incident detection, notifications, and core dashboards MUST keep working normally while displaying a clear degraded AI status badge.

## Alternatives Considered
- **Always-on monolithic Compose stack:** Rejected. Slow cold starts, excessive RAM consumption, brittle first-run experience for contributors without a GPU.

## Consequences / Trade-offs
- **Pros:** Fast daily development, easy CI runs (core profile only), clean graceful degradation, realistic production resilience.
- **Cons:** Must explicitly test both AI-enabled and AI-offline code paths.
