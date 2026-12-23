# 20 — Docker Compose Profiles & Optional Observability

## What It Is

TracePilot AI uses **Docker Compose** (`infrastructure/docker/docker-compose.yml`) to keep default local infrastructure lightweight (`postgres` with `pgvector` + `redis`), while placing optional components behind **named profiles**:
- `mail` — **Mailpit** (SMTP `:1025`, UI `:8025`) for local email testing.
- `observability` — **Prometheus** (`:9090`) + **OpenTelemetry Collector** for metrics/traces.

*(Documented in `docs/decisions/0008-local-first-docker-profiles-and-optional-ai.md`.)*

---

## Actual Resource Limits (`docker-compose.yml`)

| Container | Image | Port (Loopback Only) | Memory Limit | Profile |
| --- | --- | --- | --- | --- |
| `tracepilot-postgres` | `pgvector/pgvector:pg16` | `127.0.0.1:5434` | `512M` | default |
| `tracepilot-redis` | `redis:7-alpine` | `127.0.0.1:6380` | `192M` | default |
| `tracepilot-mailpit` | `axllent/mailpit:v1.35.1` | `127.0.0.1:1025` / `8025` | `128M` | `mail` |
| `tracepilot-prometheus` | `prom/prometheus:v3.2.1` | `127.0.0.1:9090` | `256M` | `observability` |
| `tracepilot-otel-collector` | `otel/opentelemetry-collector-contrib:0.120.0` | loopback | bounded | `observability` |

**Security defaults:** Every port binds explicitly to `127.0.0.1` (never `0.0.0.0` exposed to local Wi-Fi), and containers set `security_opt: ['no-new-privileges:true']`.

---

## Actual Code Excerpt: Prometheus Scrape Config

From [infrastructure/prometheus/prometheus.yml](file:///D:/TracePilot%20AI/infrastructure/prometheus/prometheus.yml#L1-L12):

```yaml
global:
  scrape_interval: 15s
  evaluation_interval: 15s

scrape_configs:
  - job_name: tracepilot-api
    metrics_path: /metrics
    static_configs:
      - targets: ['host.docker.internal:4100']
    relabel_configs:
      - target_label: service
        replacement: tracepilot-api
```

**Explanation:** Express exposes Prometheus exposition format on `GET /metrics` (`apps/api/src/app.ts:86-89`, implemented in `apps/api/src/core/metrics.ts`), tracking low-cardinality HTTP request counts, status classes, and latency histograms—**never** user IDs, raw URLs with UUIDs, or sensitive query parameters!

---

## Safe Startup & Shutdown Commands

```powershell
# Start core DB + Redis (preserves named volumes!)
npm run infra:up

# Start optional Mailpit
npm run mail:up

# Start optional Prometheus + OTel Collector
docker compose --env-file .env -f infrastructure/docker/docker-compose.yml --profile observability up -d

# Safe shutdown (NEVER pass -v!)
npm run infra:down
```

---

## What Happens If Prometheus or OTel Are Stopped?

Nothing breaks in TracePilot AI! The Express API still records lightweight in-process metrics and keeps serving `/metrics` whenever a scraper reconnects.

---

## Common Mistakes

1. **Running `docker compose down -v`:** Permanently deletes `tracepilot_pgdata` (all users, embeddings, incidents, investigations!).
2. **Putting UUIDs or emails in Prometheus labels:** Causes **high-cardinality explosion** that exhausts Prometheus RAM.
3. **Binding Postgres/Redis ports to `0.0.0.0`:** Exposes local dev databases to untrusted networks.

---

## Practical Exercises

1. Curl `http://127.0.0.1:4100/metrics` and inspect the metric names and labels exposed.
2. Run `docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"` and verify every port binds `127.0.0.1`.
3. Inspect `infrastructure/otel-collector/otel-collector-config.yaml`.

---

## Interview Questions & Answers

- **Beginner:** *Why use named Docker volumes (`tracepilot_pgdata`) instead of container filesystem storage?*  
  **Answer:** Containers are ephemeral; stopping or upgrading an image destroys its writable layer unless data lives on a mounted volume.
- **Intermediate:** *What is label cardinality in Prometheus?*  
  **Answer:** Each unique combination of label values creates a separate time series in memory. Route templates (`/services/:id`) are fine; raw IDs (`/services/550e...`) explode RAM.
- **Advanced:** *Why separate `infra:up` from optional profiles (`mail`, `observability`)?*  
  **Answer:** Developers on 16 GB laptops only pay RAM/CPU overhead for the components they actively need while keeping full Compose reproducibility.
