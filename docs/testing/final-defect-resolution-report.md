# Final Defect Resolution, Quality Review & Engineering Knowledge Transfer Report

**Date:** 2026-12-23  
**Base Checkpoint:** `cffc70b` (Phase 15A)  
**Environment:** Windows 11, 16 GB RAM, NVIDIA RTX 2050 (4 GB VRAM), Ollama `qwen3:4b`, CPU `sentence-transformers/all-MiniLM-L6-v2`  
**Databases:** PostgreSQL `16.15` (`pgvector v0.8.6`, `11` additive migrations, zero resets, existing demo records preserved)

---

## 1. Defects Resolved & Root Causes

| # | Defect | Severity | Root Cause | Fix & Modified Files | Regression / Live Proof |
| --- | --- | --- | --- | --- | --- |
| **1** | Creating an ingestion credential returned `"Request body contains malformed JSON."` | **Critical** | `apps/web/src/features/logs/api/logs.api.ts:96` called `JSON.stringify({ name, scopes })` even though `apiRequest()` in `apps/web/src/lib/api/client.ts:110` already serializes `options.body`, producing double-encoded JSON. Scanned all of `apps/web/src` — this was the only occurrence. | Passed plain object `{ name, scopes }` in `logs.api.ts`. Added `apps/web/src/tests/logs-api.test.ts`. | Unit test **1/1 PASS**; live API acceptance verified `logs:write` (`201`), `metrics:write` (`201`), combined (`201`), rotate (`200`), revoke (`200`), `listLeaksSecret=false`, `401` unauthorized, `400` malformed JSON. |
| **2** | Structured logs & metrics end-to-end verification + external Express connection guide | **High** | Needed live disposable verification covering all log levels, dedupe, redaction, scope enforcement, and metrics aggregation. | Verified against live stack + documented safe PowerShell connection snippet below (Section 2). | `test:logs` **3/3 PASS**, `test:metrics` **2/2 PASS**; live `POST /ingest/logs` (`202`, `accepted=4`, `dup=1`, `redacted=true`, `metricsKeyDenied=403`) & `POST /ingest/metrics` (`202`, `overview=200`, `reqs=20`). |
| **3** | AI investigation duration confusion (`1 second` vs `1 min`), state-count vs duration mix-up, empty `recommended_checks`, weak process-down reasoning | **High** | LLM had to subtract raw timestamps itself and lacked explicit rules separating counts, windows, and process unavailability from network faults. | `apps/api/src/modules/investigations/evidence-builder.ts` adds deterministic `TIMELINE` item (`source: 'deterministic-duration'`) when `resolvedAt` is present. `apps/ai-service/app/services/prompts.py` bumped to `PROMPT_VERSION = "v1.2.0"` with strict rules on duration/count separation, `CONNECTION_ERROR` process-down checks, consistent `missing_information`/`limitations`, grounded `recommended_checks`, and no fabricated OS commands (`Get-Service`). | `test:investigations` **4/4 PASS**; `test:ai` **38/38 PASS**. |
| **4** | Conversational AI repeated generic incident report on follow-up, dropped recovery command, and invented `Get-Service` | **High** | Per-message history truncation (`600` chars API / `500` chars Python) clipped earlier commands; no `FOLLOW_UP` intent caused unnecessary MCP tool calls and incident report formatting. | `apps/api/src/modules/assistant/assistant.service.ts:264` cap raised `600 → 1600`. `apps/ai-service/app/schemas/assistant.py` added `FOLLOW_UP` intent & `max_length: 2000`. `apps/ai-service/app/graph/assistant_workflow.py` (`lg-chat-v1.1.0`) raised budgets (`MAX_HISTORY_CHARS=5200`, `MAX_CONTEXT_JSON_CHARS=5600`), added `FOLLOW_UP` intent skipping MCP, expanded pronoun RAG queries, enforced concise direct answers without forced templates, and banned `Get-Service`. | `test:assistant` **2/2 PASS**; new `test_follow_up_intent_skips_mcp_and_preserves_history_verbatim` **PASS**; **live `qwen3:4b` 2-turn verified**: `intent2=FOLLOW_UP`, recalled `Orders API`, `4200`, and `npm run demo:healthy` cleanly with zero `Get-Service`. |
| **5** | RAG omitted relevant `Diagnostic Checks` / `Recovery Procedure` sections | **Medium** | Top-K ranking could return multiple chunks from the same verbose section heading. | `apps/api/src/modules/knowledge/knowledge.service.ts:445` oversamples `2×` ranked candidates and applies heading-level diversity (`${documentId}:${heading.toLowerCase()}`) before truncating to `input.limit`. | `test:knowledge` **6/6 PASS**; live RAG evaluation: `q1` (`45ms`, `4` hits, **4 unique headings**: `Recovery Procedure`, `Escalation`, `Service Information`, `Diagnostic Checks`), `q2` (`76ms`, top Redis doc), `qNoMatch` (`36ms`, **`0` hits**). |
| **6** | Outdated `"Service monitoring not yet connected"` placeholder & Markdown copy/numbering polish | **Medium** | `ProjectDetailPage.tsx` retained a pre-Phase-4 placeholder card; `SafeMarkdown.tsx` allowed header bar `"Copy"` text selection, omitted `aria-hidden` on copy icons, and reset `<ol>` numbering after breaks. | Replaced placeholder with live **Service monitoring & observability** card linking to `/services`, `/monitoring`, `/logs`, `/metrics`, and `/incidents`. Updated `SafeMarkdown.tsx` with `select-none`, `aria-hidden="true"`, and `<ol start={listStart}>`. Confirmed `UI Preview` is gated behind `import.meta.env.DEV` in `Sidebar.tsx` and `AppLayout.tsx`. | Prettier, ESLint, `typecheck`, `build` **PASS**; `assistant-ui.test.tsx` **PASS**. |
| **7** | Standalone worker did not generate notifications on automatic incident recovery | **High** | `apps/worker/src/monitoring/incident-evaluator.ts` called `enqueueAutoIncidentNotifications` only on `CREATED_AUTO`, omitting the `RESOLVE` (`RESOLVED_AUTO`) branch. | Added deduplicated `enqueueAutoIncidentNotifications` (`type: 'INCIDENT_RESOLVED'`, `dedupeKey: incident:${id}:auto-resolved:YYYY-MM-DDTHH:mm`) inside the atomic `WHERE status <> 'RESOLVED'` branch. | `test:incidents` **1/1 PASS**, `test:notifications` **1/1 PASS**. |
| **8** | Latent startup bug in optional embedding warmup (`EMBEDDING_WARMUP_ON_STARTUP=true`) | **Medium** | `apps/ai-service/app/main.py` imported nonexistent `app.knowledge.embeddings.embed_texts` (real module is `app.knowledge.embedding` with cached `app.api.routes.knowledge.provider().encode`). | Updated `main.py` to call `embedding_provider().encode(["warmup"])` inside a safe try/except background coroutine logging warnings without crashing FastAPI. | `lint:ai` **0 errors**; `test:ai` **38/38 PASS**; live FastAPI `/healthz` & `/readyz` **200 OK**. |

---

## 2. Connecting an External Express App (Safe PowerShell Guide)

Never hardcode or commit ingestion secrets. Create a scoped credential in **Service Details → Ingestion Credentials** (`logs:write`, `metrics:write`, or both), copy the one-time secret, and pass it via environment variable:

```powershell
# 1. Prompt securely (keeps secret out of shell history)
$secureKey = Read-Host "Paste TracePilot ingestion key" -AsSecureString
$env:TRACEPILOT_INGEST_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
)
$env:TRACEPILOT_METRICS_KEY = $env:TRACEPILOT_INGEST_KEY
$env:TRACEPILOT_API_URL = "http://127.0.0.1:4100"

# 2. Test structured logs (INFO / WARN / ERROR / FATAL)
node examples/demo-service/log-producer.mjs normal
node examples/demo-service/log-producer.mjs warnings
node examples/demo-service/log-producer.mjs errors

# 3. Test Express metrics middleware workload
node examples/demo-service/workload-demo.mjs mixed

# 4. Remove secrets from the current terminal session
Remove-Item Env:TRACEPILOT_INGEST_KEY, Env:TRACEPILOT_METRICS_KEY
```

To embed metrics collection in an external Express app, import `createMetricsReporter` from [examples/demo-service/metrics-reporter.mjs](file:///D:/TracePilot%20AI/examples/demo-service/metrics-reporter.mjs) and register `app.use(reporter.middleware)` with `await reporter.close()` on `SIGINT`/`SIGTERM`.

---

## 3. Security & Dependency Audit Results

### Official npm Registry Audit (`npm audit --registry=https://registry.npmjs.org`)
- **Result:** **16 vulnerabilities (5 moderate, 9 high, 2 critical)** — no `npm audit fix --force` or breaking major upgrades were applied.
- **Breakdown & Relevance:**
  - **Dev/Test tooling only (not shipped in runtime containers/bundles):** `tinypool <=2.1.1` (2 critical), `@vitest/mocker <=4.1.11` / `vitest` (moderate), `parse5 7.0.0–8.1.0` / `jsdom` (high), `playwright <1.55.1` / `@playwright/test` (high).
  - **Runtime transitive / major-upgrade paths:** `cron-parser <=5.10.0` (moderate, via `bullmq`), `semver 7.0.0–7.8.5` (moderate, via `bullmq`), `uuid <11.1.1` (moderate, via `bullmq`), `effect <=3.22.0` (high, via `@prisma/config`/`prisma`), `mysql2 <=3.24.6` (high, via `prisma` — TracePilot uses **PostgreSQL only**, never MySQL), `zod <4.6.6` (high — v4 is a breaking major migration).

### Python Dependency Audit (`uvx pip-audit --no-deps --disable-pip`)
- **Result:** **9 known vulnerabilities across 3 transitive packages** (0 direct vulnerabilities in `fastapi`, `langgraph`, `mcp`, `pydantic`, `sentence-transformers`, `torch`, `uvicorn`, `pyjwt`, `cryptography`):
  - `httpcore2==2.3.0` (`PYSEC-2026-3844`, fix `2.10.0`)
  - `httpx2==2.3.0` (`PYSEC-2026-3849`, `PYSEC-2026-3848`, `PYSEC-2026-3846`, fixes `2.11.0`/`2.12.0`)
  - `setuptools==78.1.0` (`PYSEC-2025-49`, `PYSEC-2026-3447`, `GHSA-xmj3-9gf7-h52w`, fixes `78.1.1`/`83.0.0`/`84.1.0`)

### Secret & Hygiene Checks
- `git grep` secret-pattern scan across tracked files matched **only** synthetic unit-test fixtures (`apps/api/tests/log-sanitizer.test.ts`, `apps/api/tests/logs/logs.integration.test.ts`).
- `console.log(` scan across `apps/api/src`, `apps/worker/src`, `apps/web/src`, and `packages/*/src`: **0 matches**.
- `body: JSON.stringify` scan across `apps/web/src`: **0 remaining occurrences** (only `client.ts:110` encodes `options.body`).

---

## 4. Engineering Knowledge Transfer (`docs/learning/`)

Created **23 source-grounded guides** (`00-LEARNING-ROADMAP.md` through `22-SYSTEM-DESIGN-INTERVIEW.md`) covering every layer of TracePilot AI, all 9 end-to-end lifecycles, verified file paths, real code excerpts, Mermaid diagrams, failure behavior, exercises, and beginner/intermediate/advanced interview Q&A.

---

## 5. Verification Summary (Current Session)

| Check | Result |
| --- | --- |
| `npm run db:status` | **PASS** (`11 migrations — Database schema is up to date`) |
| `npm run format:check` | **PASS** (`All matched files use Prettier code style!`) |
| `npm run typecheck` | **PASS** (all 6 TS workspaces) |
| `npm run lint` | **PASS** (`0` errors) |
| `npm run lint:ai` | **PASS** (`All checks passed!`) |
| `npm run build` | **PASS** (all 6 TS workspaces, Vite built in `27.07s`) |
| `npm run test:ai` | **PASS** (`38/38` in `10.61s`) |
| `npm run test:logs` | **PASS** (`3/3` in `13.18s`) |
| `npm run test:metrics` | **PASS** (`2/2` in `8.87s`) |
| `npm run test:incidents` | **PASS** (`1/1` in `9.65s`) |
| `npm run test:investigations` | **PASS** (`4/4` in `5.62s`) |
| `npm run test:knowledge` | **PASS** (`6/6` in `3.72s`) |
| `npm run test:assistant` | **PASS** (`2/2` in `2.82s`) |
| `npm run test:notifications` | **PASS** (`1/1` in `4.02s`) |
| `npm run health` | **PASS** (API, PG, `pgvector v0.8.6`, Redis, AI via API, FastAPI, Web all `UP`) |
| Live Acceptance Script (disposable user) | **PASS** (Auth+Mailpit, Credentials, Logs, Metrics, live `qwen3:4b` `FOLLOW_UP` recall, FastAPI `/readyz`) |
| Live RAG Diversity Eval | **PASS** (`q1`: `45ms`, `4/4` unique headings; `q2`: `76ms`; `qNoMatch`: `36ms`, `0` hits) |
| Full `apps/web` Vitest (`--maxWorkers=1`) | **PASS** (`13/13` files, `51/51` tests in `191.36s`) |
| Playwright E2E (`logs-lifecycle`, `incidents-lifecycle`) | **PASS** (`logs-lifecycle.spec.ts` `19.6s`; `incidents-lifecycle.spec.ts` `27.5s` solo — initial combined failure was CPU contention during concurrent Vitest Argon2id hashing) |

---

## 6. Remaining Known Limitations

1. **Dependency advisories requiring major/transitive upgrades** (`vitest`, `zod` v4, `prisma`/`effect`, `bullmq` transitive deps, `httpx2`/`httpcore2`/`setuptools`) are documented transparently and left pinned pending planned maintenance upgrades.
2. **Cold CPU MiniLM embedding load** takes ~`18.7s` on first call when `EMBEDDING_WARMUP_ON_STARTUP=false` (default to save RAM). Handled via raised timeouts (`45s`/`50s`).
3. **4B local model variance:** Even with `PROMPT_VERSION = "v1.2.0"`, `ECHOED_QUESTION` retry guard, and `FOLLOW_UP` intent routing, `qwen3:4b` remains smaller than frontier cloud models; all AI outputs require human review before remediation.
4. **Windows combined Playwright runner contention:** Running all 5 E2E specs sequentially inside one process on Windows can stall; targeted multi-spec or per-spec runs execute reliably with system Chrome.
