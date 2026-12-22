# AI Incident Investigations API & Architecture (Phase 8A / 8A.1)

TracePilot AI performs **read-only, evidence-based incident investigation** using a local Ollama model (`qwen3:4b`). Core monitoring, logging, metrics, and incident management continue to operate normally when the AI service or Ollama is disabled or offline.

## Why This Architecture?

- **Why Express calls FastAPI:** Express owns authentication, workspace RBAC, database transactions, and evidence assembly. FastAPI isolates Python AI tooling, Pydantic validation, prompt management, and model communication so slow inference never blocks web requests.
- **Why Ollama runs separately:** Ollama manages local GPU/VRAM model lifecycle (`qwen3:4b` fits comfortably inside 4 GB VRAM on RTX 2050) without coupling Python dependencies to model weights.
- **How evidence is selected:** Express queries only the authorized incident, recent health checks, metric summaries (with `+Inf` overflow indicators), bounded `ERROR`/`WARN` logs, and timeline events. Each item receives a stable ID (`E001`, `E002`, ...), secrets are redacted twice (Express + FastAPI), and a strict character budget always preserves `E001` (the triggering observation).
- **Context window & structured output:** The prompt wraps all untrusted text inside `<<<UNTRUSTED_INCIDENT_EVIDENCE_START>>>` / `END` delimiters and requests strict JSON via Ollama's schema mode (`think: false` on Qwen3). Pydantic rejects invalid JSON, unknown fields, non-categorical confidence values, duplicate IDs, and **any fabricated evidence ID** (e.g. `E999`), retrying at most once.
- **Background jobs:** `POST .../investigations` stores a `QUEUED` snapshot and pushes a job to BullMQ (`concurrency: 1`), returning `202` immediately.

## Permissions

| Role | `AI_INVESTIGATION_CREATE` | `AI_INVESTIGATION_READ` |
| --- | :---: | :---: |
| `ADMIN` | Yes | All statuses |
| `DEVELOPER` | Yes | All statuses |
| `VIEWER` | No (`403`) | `COMPLETED` only |

## Endpoints

### Express Public API (Authenticated + Workspace RBAC)
- `POST /api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/incidents/:incidentId/investigations` → `202 QUEUED` (or `200` with `deduplicated: true` if an active job has the same evidence fingerprint)
- `GET .../incidents/:incidentId/investigations` → List investigations for an incident
- `GET .../incidents/:incidentId/investigations/:investigationId` → Get single investigation & validated result

### FastAPI Internal API (Not exposed to browsers)
- `GET /healthz` → Liveness
- `GET /readyz` → Distinguishes `ai_disabled`, `ollama_unavailable`, `model_missing`, `model_ready`
- `POST /api/v1/investigations/analyze` → Protected by `X-Internal-Service-Token` (`AI_INTERNAL_API_KEY`)

## PowerShell Quick Reference

```powershell
# 1. Verify Ollama is running and list installed models
ollama list
Invoke-RestMethod http://127.0.0.1:11434/api/tags

# 2. Check FastAPI readiness
$aiLine = Get-Content .env | Where-Object { $_ -match '^AI_SERVICE_URL=' } | Select-Object -First 1
$aiBaseUrl = ($aiLine -split '=', 2)[1]
Invoke-RestMethod "$aiBaseUrl/readyz"

# 3. Start the AI service
npm run dev:ai

# 4. Request an investigation (replace placeholders)
$headers = @{ Authorization = "Bearer <ACCESS_TOKEN>" }
Invoke-RestMethod -Method Post -Headers $headers `
  "http://127.0.0.1:4100/api/v1/workspaces/<WS_ID>/projects/<PROJ_ID>/environments/<ENV_ID>/incidents/<INC_ID>/investigations"

# 5. Retrieve investigation status and results
Invoke-RestMethod -Headers $headers `
  "http://127.0.0.1:4100/api/v1/workspaces/<WS_ID>/projects/<PROJ_ID>/environments/<ENV_ID>/incidents/<INC_ID>/investigations/<INV_ID>"
```


## Backend stabilization (Phase 8A.1)

- Set a nonempty, randomly generated local `AI_INTERNAL_API_KEY` in the ignored root environment file. Both services consume the same token. Missing or empty configuration fails closed with `401 INTERNAL_AUTH_FAILED`.
- `AI_REQUEST_TIMEOUT_SECONDS` defaults to 240 seconds (range 2-600) per Ollama generation, including cold loading. Express derives its overall timeout as twice that value plus 10 seconds to accommodate the one structured-output retry. Readiness probe timeouts remain independent.
- Express validates the complete AI response shape, request/contract metadata and evidence references before persistence.
- The database record is durable before queue submission. A 15-second recovery sweep checks up to 25 queued records and restores missing queue jobs. Active fingerprint uniqueness and atomic `QUEUED to RUNNING` claims prevent concurrent duplicate execution.
- Transient `PROVIDER_BUSY`, `PROVIDER_TIMEOUT` and `PROVIDER_UNAVAILABLE` errors return the investigation to `QUEUED` for the second BullMQ attempt (2-second exponential backoff). Permanent failures and exhausted attempts persist `FAILED` and a failure audit event. Completion and failure audit events commit in the same transaction as the terminal status.
- A bounded recovery pass marks over-age queued records (2 hours) and stale running records (request timeout plus 60 seconds) failed with `STALE_JOB`. This explicitly terminates abandoned work instead of risking concurrent inference. A new request can be submitted after failure.
- API shutdown stops recovery, drains the investigation worker and closes its queue and Redis connections before releasing database resources.

Live verification on 2026-12-21 used a dedicated Demo environment, existing qwen3:4b and a FastAPI port 8101 because an earlier TracePilot service occupied 8100. Successful inference took 27,069 ms with three valid citations and zero structured-output retries. The completed database record, history API, active-request deduplication, viewer permissions, outsider isolation and unauthenticated denial were checked. With FastAPI stopped, the investigation exhausted two real BullMQ attempts and persisted `PROVIDER_UNAVAILABLE`. The API and monitoring worker remained healthy. The local ignored environment now uses port 8101; the example configuration retains the standard 8100 default.


## Phase 8B browser integration

- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/investigations` returns up to 50 latest investigations by default (maximum 100). Optional filters are `status` and `serviceId`. Every query is scoped to the selected environment, and VIEWER results are completed-only.
- The incident history endpoint adds `currentFingerprint` when no active investigation is present. A mismatch indicates newer evidence. Detail responses include the authorized requester's display name.
- Socket.IO uses the existing authorized incident environment subscription and sends an `investigations:event` invalidation containing scope identifiers only. Pending/failed events require creation permission, completed events require read permission. The browser retrieves results over the authorized REST endpoints, with 3.5-second active detail/incident polling and 5-second active environment polling as fallback. Terminal statuses stop polling.
- Evidence citations resolve against the saved snapshot. Historical log and metric links carry the exact time window and service. Health-check navigation passes a bounded historical window. Expired telemetry is represented by the snapshot and empty source views. Generated text is rendered as inert React text.
- AI service readiness is read through Express's optional readiness dependency check using FastAPI /readyz (Ollama tags only); this never launches inference.

Browser routes use the scoped environment prefix `/workspaces/:workspaceId/projects/:projectId/environments/:environmentId`, followed by `/investigations` for history or `/incidents/:incidentId/investigations/:investigationId` for one analysis. `/investigations` redirects to the selected environment.

## Phase 9B RAG-enhanced investigations

The existing investigation routes and permissions are unchanged. After claiming an investigation, the worker uses the scoped incident-aware hybrid search and retains up to three semantically relevant excerpts (700 characters each). Retrieval is bounded to 45 seconds for the embedding HTTP request. The worker persists the selected excerpts in `evidenceSnapshot.knowledge` before calling FastAPI. This JSON snapshot contains `status` (`RETRIEVED`, `NO_MATCH`, or `UNAVAILABLE`) and `sources` with `id` (K001 etc.), `documentId`, `versionId`, `chunkId`, `title`, `heading`, and sanitized `text`. Retry attempts reuse the snapshot. Earlier snapshots without the property remain valid.

The internal analysis request includes this optional knowledge object. FastAPI has separate allowlists for E incident evidence and K documentation references. Observed facts and probable causes retain only E citations. `recommended_checks` supports an optional `runbook_ids` array; both services reject nonexistent or duplicate citations. The prompt distinguishes general runbook guidance from actual incident observations. Retrieved content is framed as untrusted JSON and cannot grant permission to execute any action. When retrieval is unavailable or returns no relevant samples, analysis continues with evidence and the UI explains the limitation. The browser opens preserved excerpts and their stable identifiers instead of consulting current document content. No API or database migration is required for historical results.
