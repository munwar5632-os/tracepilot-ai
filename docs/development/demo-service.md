# Local Demo Service (`examples/demo-service`)

`examples/demo-service` is a minimal, standalone, loopback-only HTTP server used to test TracePilot AI's real HTTP health check engine, state transitions, failure categories, and timeouts without touching unrelated applications.

---

## 1. Security Boundaries

- **Loopback Only:** Refuses to bind to any host other than `127.0.0.1`, `localhost`, or `::1`.
- **No Remote-Control Endpoints:** Modes are chosen solely at process startup via CLI/environment variables. There are no `/set-mode` or shutdown HTTP endpoints.
- **Minimal Surface:** Responds only to `GET` and `HEAD` on `/health` and `/readyz`; all other routes return `404`.
- **Default Port:** `127.0.0.1:4200` (configurable via `DEMO_HOST` and `DEMO_PORT`).

---

## 2. Running the Demo Service

From the repository root (`D:\TracePilot AI`):

```powershell
# Healthy mode (HTTP 200 JSON)
npm run demo:healthy

# Unhealthy mode (HTTP 503 JSON)
npm run demo:unhealthy

# Slow mode (HTTP 200 after DEMO_SLOW_DELAY_MS, default 3500ms)
npm run demo:slow
```

To customize delay or port in PowerShell:

```powershell
$env:DEMO_SLOW_DELAY_MS="2500"
$env:DEMO_PORT="4200"
npm run demo:slow
```

Stop with `Ctrl+C` (handles `SIGINT` and `SIGTERM` gracefully).

---

## 3. Environment Configuration for TracePilot API

To allow local manual checks against the demo service during development, `.env` should contain:

```dotenv
MONITORING_ALLOW_LOOPBACK_TARGETS=true
MONITORING_APPROVED_TARGETS=http://127.0.0.1:4200/health,http://127.0.0.1:4200/readyz
MONITORING_CHECK_COOLDOWN_SEC=1
MONITORING_MAX_RESPONSE_BYTES=16384
```

> **Production Safety:** `MONITORING_ALLOW_LOOPBACK_TARGETS` is ignored when `NODE_ENV=production` — loopback targets are unconditionally rejected in production. `.env.example` ships with `MONITORING_ALLOW_LOOPBACK_TARGETS=false`.

---

## 4. Endpoints

| Method | Path | `healthy` | `unhealthy` | `slow` |
| --- | --- | :---: | :---: | :---: |
| `GET` / `HEAD` | `/health` | `200 OK` | `503 Service Unavailable` | `200 OK` after delay |
| `GET` / `HEAD` | `/readyz` | `200 OK` | `503 Service Unavailable` | `200 OK` after delay |
| Any | Other paths | `404 Not Found` | `404 Not Found` | `404 Not Found` |

## 5. Testing Continuous Background Monitoring (Phase 4B)

With `npm run dev:worker` running (default `MONITORING_ENABLED=true` and `MONITORING_DISPATCH_INTERVAL_MS=5000`), start the demo service (`npm run demo:healthy`), register `http://127.0.0.1:4200/health` with `checkIntervalSeconds: 15`, and observe automatic `SCHEDULED` checks via:
- `GET .../services/:serviceId/latest-check`
- `GET .../services/:serviceId/statistics?range=1h`
- `GET .../services/:serviceId/timeseries?range=1h&bucket=1m`
- `npm run monitoring:status`

Switch between `npm run demo:unhealthy` and `npm run demo:healthy` to watch automatic `DEGRADED` → `DOWN` → `HEALTHY` transitions.

Example `healthy` response body:
```json
{
  "service": "tracepilot-demo-service",
  "status": "ok",
  "mode": "healthy",
  "endpoint": "/health",
  "timestamp": "2026-12-20T12:00:00.000Z"
}
```


## Phase 8B - Demonstrating AI investigation

1. Start the existing infrastructure, API, worker, frontend and local AI service using the documented npm scripts. Keep the configured Ollama model `qwen3:4b` and use the local environment's FastAPI port.
2. Open a Demo environment and register the local demo service. Use the demo log producer or workload demo to generate an error burst; the deterministic incident evaluator opens a SYSTEM incident when the rule threshold is reached.
3. In Incidents, open the automatically detected incident and click **Investigate with AI**. Express persists sanitized evidence, enqueues BullMQ work, and the worker calls FastAPI and Ollama. Wait for COMPLETED.
4. Inspect the summary, hypotheses and evidence citations in the investigation result. Open the Intelligence / AI Investigations history, and reopen the same result after refreshing the browser. Only explicit authorized creation requests run the model.
5. Viewers can open completed results in authorized workspaces. They cannot initiate or see pending investigations.

The recorded Phase 8B real demo uses incident `6ad13537-3b97-4b66-aa41-b52c01f10b6b` and investigation `86e1ed24-71d5-4da3-b952-a9d56630267a`. The screenshots under `docs/screenshots/phase-8b/` use that persisted result. Automated Playwright tests start an isolated loopback provider fixture to exercise the same API/queue/database contract without consuming model inference time.
