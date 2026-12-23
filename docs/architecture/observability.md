# Observability & Operations Guide

TracePilot AI keeps the default development stack lightweight while exposing zero-dependency Prometheus metrics and optional Docker Compose observability profiles.

## Built-in Prometheus Metrics (`GET /metrics`)

The Express API exposes standard Prometheus text exposition format (`text/plain; version=0.0.4`) at `http://127.0.0.1:4100/metrics`:

- `tracepilot_process_start_time_seconds` (gauge)
- `tracepilot_process_resident_memory_bytes` (gauge)
- `tracepilot_process_heap_used_bytes` (gauge)
- `tracepilot_http_requests_total{method,route,status_class}` (counter — normalized route groups, no UUIDs/user IDs/secrets)
- `tracepilot_http_request_duration_ms` (histogram — `10ms` to `10000ms` + `+Inf`)

## Optional Docker Compose Observability Profile

To run Prometheus (`9090`) and the OpenTelemetry Collector (`4317`/`4318`) locally:

```powershell
docker compose --env-file .env -f infrastructure/docker/docker-compose.yml --profile observability up -d
```

Configurations:
- [infrastructure/prometheus/prometheus.yml](../../infrastructure/prometheus/prometheus.yml)
- [infrastructure/otel-collector/otel-collector-config.yaml](../../infrastructure/otel-collector/otel-collector-config.yaml)

To stop only the optional observability containers without affecting data volumes:

```powershell
docker compose --env-file .env -f infrastructure/docker/docker-compose.yml --profile observability stop prometheus otel-collector
```

## Security & Release Readiness Checklist

- [x] Argon2id password hashing, HS256 JWT + rotating refresh tokens with reuse family revocation
- [x] Strict RBAC & workspace/project/environment isolation verified across API, MCP, Assistant, and Notifications
- [x] Server-bound MCP scope headers (never model-supplied) & read-only `ToolAnnotations`
- [x] Double secret redaction before LLM prompts, logs, and persisted notifications/emails
- [x] SSRF-safe DNS-pinned HTTP/HTTPS monitoring prober
- [x] All 11 additive Prisma migrations applied cleanly on both `tracepilot_dev` and `tracepilot_test`
- [x] Zero secrets committed; `.env` and temp files ignored
- [x] All 13 backend integration suites, 12 frontend test files (`50` tests), and 37 Python AI tests passing
