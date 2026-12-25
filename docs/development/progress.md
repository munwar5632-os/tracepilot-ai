# Development Progress Log

This file is the live status tracker updated at the end of every phase.

---

## Phase Status Summary

| Phase | Title | Status | Notes |
| --- | --- | --- | --- |
| **Phase 0** | Architecture & Documentation | **Completed** | Workspace inspected, skeleton created, all 15 deliverables written & verified |
| **Phase 1 & 1.1** | Foundation, Scaffolding & Infra Verification | **Completed & Verified** | Docker Postgres `16.15` (`5434`), `pgvector` `0.8.6`, Redis `7` (`6380`), Express, Worker/BullMQ, FastAPI+Ollama, Web, CORS, CI config |
| **Phase 2A** | Database Foundation, Prisma ORM & Migrations | **Completed & Verified** | Prisma `7.10.1` + `@prisma/adapter-pg` single `pg.Pool`; 10 models migrated; idempotent seed; 18/18 real PG integration tests |
| **Phase 2B** | Registration, Credential Auth & Auto Workspace | **Completed & Verified** | Argon2id, strict Zod validation, atomic user+workspace+`ADMIN`+audit tx, generic `202`/`401`, Redis Lua rate limiting |
| **Phase 2C** | JWT Access Tokens, Rotating Refresh & Sessions | **Completed & Verified** | `jose` HS256 JWT (`15m`), `HttpOnly` 32-byte `base64url` refresh tokens (SHA-256 digest only), PostgreSQL `FOR UPDATE` rotation + replay family revocation, CSRF + Origin allowlist, `/me`, `/logout`, `/logout-all`, `/sessions`, `74/74` tests passing |
| **Phase 2D** | Email Verification, Password Reset & Mailpit | **Completed & Verified** | Mailpit (`axllent/mailpit:v1.35.1`, `1025`/`8025`), Nodemailer + BullMQ transactional outbox (`email_deliveries` migration), pure `pg.Pool` worker repository, `#token=` templates, `POST`-only verify, atomic reset + session revocation; **Phase 2D remaining worker-restart & reset-rollback tests completed in Phase 2E (`6/6`)** |
| **Phase 2E** | RBAC, Workspace Isolation, Projects & Environments | **Completed & Verified** | 16 deny-by-default permissions, live DB membership checks, `FOR UPDATE` last-admin protection, atomic workspace/project creation, last-env delete guard, read-only cursor-paginated audit logs, `100/100` tests |
| **Phase 3A** | Frontend Foundation, Branding, App Shell & UI System | **Completed & Verified** | Original SVG pulse logo/wordmark/favicon, dark/light tokens, collapsible sidebar (fits 1366x768), mobile drawer, `Ctrl+K`/`Cmd+K` command palette, Radix/shadcn UI library, redesigned `/system-status`, dev-only `/dev/ui-preview` (excluded from prod), **112/112** tests + 7 real Chrome screenshots |
| **Phase 3B** | Frontend Authentication & Session Integration | **Completed & Verified** | Typography/contrast polish, clean customer-facing nav, `127.0.0.1` standardization, 7 real auth pages (`/login`, `/register`, `/check-email`, `/verify-email`, `/forgot-password`, `/reset-password`, `/settings/security`), in-memory-only access tokens, Web Locks cross-tab refresh + `BroadcastChannel` + `sessionEpoch` abort, route guards, real `OverviewPage` + `AccountMenu`, **124/124** automated tests (incl. Playwright real-Chrome E2E) + 12 screenshots |
| **Phase 3C** | Workspace, Project, Environment, Member & Audit Log UI | **Completed & Verified** | Phase 3B feedback fixes (no duplicate verify link, friendly security copy, pluralization, clean nav), user/workspace-scoped query keys & context store, real header `WorkspaceSwitcher`/`ProjectSwitcher`/`EnvironmentSwitcher`, redesigned `OverviewPage`, `/workspaces`, `/workspaces/:id`, `/workspaces/:id/settings`, `/workspaces/:id/projects`, `/workspaces/:id/projects/:projectId` (environments table + dialogs), `/workspaces/:id/members` (desktop table + mobile cards), `/workspaces/:id/audit-logs` (`ADMIN` only + detail drawer), **138/138** automated tests + **17** real Chrome screenshots under `docs/screenshots/phase-3c/` |
| **Phase 4A** | Service Registration, Monitoring DB & HTTP Health Engine | **Completed & Verified** | `@tracepilot/monitoring` (strict exact allowlist, DNS pinning, zero-body native HTTP/HTTPS probe, deterministic state machine), additive migration `20261220120000_add_service_monitoring_foundation` (`monitored_services`, `health_checks`, compound FKs, `CHECK` constraints, `Restrict` delete protection), 8 new permissions, 6 audit events, 10 REST endpoints, standalone `examples/demo-service` (`127.0.0.1:4200`), real demo lifecycle verified, **159/159** automated tests passing |
| **Phase 4B** | Continuous Background Monitoring, BullMQ Scheduling & Stats | **Completed & Verified** | BullMQ `5.81.6` Job Schedulers (`tracepilot-monitoring-control` + `tracepilot-health-checks`), additive migration `20261220140000_add_service_scheduling_and_windows` (`next_check_at`, `last_scheduled_at`, `last_scheduled_check_at`, `scheduling_lease_until`, `service_monitoring_windows`), `FOR UPDATE SKIP LOCKED` dispatcher with missed-slot coalescing, shared Redis lock + `ON CONFLICT DO NOTHING`, `statistics`/`timeseries`/`latest-check` APIs, bounded retention cleanup, `npm run monitoring:status` (`HEALTHY`), real automatic demo verified, **169/169** automated tests passing |
| **Phase 4C** | Real-Time Monitoring Dashboard, Socket.IO & Analytics | **Completed & Verified** | Coverage accounting corrected (`9/9 = 100%` without masking cap), Redis Pub/Sub + Socket.IO `4.8.1` (JWT/session auth, scoped rooms, periodic revocation), Recharts `LatencyChart`/`SuccessRateChart` (`connectNulls={false}`), `MonitoringDashboardPage`, `ServicesPage`, `ServiceDetailsPage`, `AuditLogsPage` actor filter, toast limits/dedupe, live Chrome E2E (`UNKNOWN → HEALTHY → DEGRADED → DOWN → HEALTHY → PAUSE → RESUME → ARCHIVE`), 12 screenshots under `docs/screenshots/phase-4c/`, **177** tests passing |
| **Phase 4C.1** | Monitoring Accuracy & Frontend Quality Refinement | **Completed & Verified** | Confirmed Phase 4C `>100%` screenshots were stale (pre-`pendingGraceMs: 0` fix); added `5m`/`15m` ranges (`15s`/`30s` buckets, default `15m`), fixed sidebar active route matching, added contextual `DOWN`/`DEGRADED`/`PAUSED`/`UNKNOWN` banners, simplified `ServiceForm` endpoint dropdown, moved desktop toasts bottom-left, fixed `AM`/`PM` wrap & Fast Refresh warning; live 3-min Chrome demo (`0` `pageErrors`, `100%` coverage without clamping) + **10** fresh screenshots under `docs/screenshots/phase-4c1/` |
| **Phase 4C.2** | E2E Rate-Limit & Add Service Dialog Stabilization | **Completed & Verified** | Parameterized `workspaceRateLimiter` via validated env vars (production default unchanged: `120/60s`), configured isolated E2E override in `scripts/run-e2e.mjs` (`400`), fixed `CreateServiceDialog`/`EditServiceDialog`/`ServiceForm` to pinned header + scrollable body + pinned footer; `test:e2e` (`2/2`), `test:workspaces` (`6/6` incl. `429`), `test:monitoring` (`4/4`), `test:web` (`41/41`), `typecheck`, `lint`, `build` passed + 2 fresh screenshots under `docs/screenshots/phase-4c2/` |
| **Phase 5** | Structured Log Ingestion & Real-Time Log Explorer | **Completed & Verified** | Additive migration `20261220163000_add_structured_logs_and_credentials` (`service_ingestion_credentials`, `log_entries`, `log_level`), `log-sanitizer` & `ingestion-credential` crypto, `POST /api/v1/ingest/logs` (single/batch, idempotent, rate-limited), scoped query/summary/credential APIs, 3 new RBAC permissions, Socket.IO `logs:subscribe`/`logs:event`, hourly batched log retention, `LiveLogsPage` + `LogVolumeChart` + `LogDetailDrawer` + `ServiceLogsSection` + `IngestionCredentialsPanel`, `examples/demo-service/log-producer.mjs`, **12** real-Chrome screenshots under `docs/screenshots/phase-5/` |
| **Phase 5.1** | Final Verification & Stabilization | **Completed & Verified** | Split `log-format.ts` (`0` ESLint warnings), added oversized (`413`), rate-limit (`429`), Socket.IO `logs:subscribe` isolation & live revocation (`ACCESS_REVOKED`) integration tests, added XSS/inert-text RTL test (`live-logs-ui.test.tsx`), added reproducible `tests/e2e/logs-lifecycle.spec.ts`; `build`, `typecheck`, `lint`, `format:check`, `test:logs` (`3/3`), `test:web` (`42/42`), `test:realtime` (`3/3`), `test:e2e` (`3/3`), `health` all passed |
| **Phase 6** | Application Metrics & Analytics | **Completed & Verified** | Additive migration `20261220173000_add_application_metrics_and_scopes` (`service_metric_intervals`, credential `scopes`), `metrics-math.ts` (weighted avg + mergeable histogram percentiles), `POST /api/v1/ingest/metrics` (`metrics:write` scope), `METRIC_READ` query APIs, Socket.IO `metrics:subscribe`/`metrics:event`, hourly batched retention, `metrics-reporter.mjs` & `workload-demo.mjs`, Live Logs dark-mode axis fix (`--tp-text-secondary`), desktop `MetricsDashboardPage` (6 charts + comparison table) & `ServiceMetricsSection`, **8** desktop screenshots under `docs/screenshots/phase-6/` |
| **Phase 7** | Deterministic Incident Detection, Rules & Management | **Completed & Verified** | Additive migration `20261221050000_add_incident_detection_and_management` (`incident_rules`, `incident_rule_evaluation_states`, `incidents`, `incident_timeline_events`), validated state machine + optimistic concurrency (`version`), 7 built-in deterministic rules, BullMQ worker evaluator, 3 RBAC permissions, 6 audit actions, `IncidentsPage` + Alert Rules UI, `docs/api/incidents.md`, `tests/e2e/incidents-lifecycle.spec.ts`, **6** desktop screenshots under `docs/screenshots/phase-7/` |
| **Phase 7.1** | Production Bundle Fix, Real-Time Incidents & Evidence | **Completed & Verified** | Fixed `jsxDEV` prod bundle bug (`esbuild.jsxDev: false` + `resolve.dedupe`), cut chunk sizes ~50%, upgraded worker evaluator to all 7 rules + sanitized evidence snapshots + repeat-breach updates without duplication, added Socket.IO `incidents:subscribe`/`incidents:event` (`INCIDENT_READ` + revocation), hardened `.e2e-state.tmp.json` cleanup, **5/5** `incidents-engine` unit tests, **5/5** E2E, **4** new desktop screenshots (`07`–`10`) under `docs/screenshots/phase-7/` |
| **Phase 8A** | Local LLM Foundation & Evidence-Based Investigation Backend | **Completed & Verified** | Phase 7.1 fixes (`(windowStart, windowEnd]`, optimistic concurrency sync + button disable, histogram overflow flags, merged wall-clock duration); FastAPI `analyze` endpoint + pluggable `OllamaProvider` (`think: false`, semaphore=1, Pydantic + evidence ID validation, double secret redaction); additive migration `20261221120000_add_incident_investigations`; `AI_INVESTIGATION_CREATE`/`READ` RBAC + BullMQ `concurrency: 1` queue; **11/11** Pytest, **0** Ruff, **1/1** `test:investigations`, **3/3** real warm Ollama `qwen3:4b` scenarios verified |
| **Phase 8A.1** | Backend Stabilization & Live Verification | **Completed & Verified** | Real qwen3:4b success and unavailable-AI retry path verified; 23 targeted tests passed, lint/typecheck/build passed. |
| **Phase 8B** | Frontend AI Investigation UI & Integration | **Completed & Verified** | Real qwen3:4b browser analysis in 114,447 ms; all 17 citation references valid; eight desktop screenshots; **58/58** targeted automated tests; build, typecheck, lint, format check and health passed. |
| **Phase 9A** | Knowledge Base Backend & Hybrid Retrieval | **Completed & Verified** | Additive pgvector migration, 12 runbooks, 120 real 384-dimensional chunks, 24-query evaluation, hybrid Hit@5 100% on positive queries; 26 targeted tests passed and all final checks passed. |
| **Phase 9B** | Knowledge Base UI & RAG Investigations | **Completed & Verified** | Workspace knowledge UI, persisted runbook snapshots, separate E/K citations, read-only prompt integration; real qwen3:4b browser demo (65,054 ms, K001–K003 + 14 E refs), 3 screenshots, 79/79 targeted unit/integration tests + 5/5 E2E specs verified in current session, lint/typecheck/build/format/health all exit 0. |
| **Phase 10** | LangGraph Agentic Investigation Workflow | **Completed & Verified** | Safe initial local Git commit (`f8dca9a`); `langgraph==1.3.5` integrated via typed 8-node `StateGraph` (`app/graph/`) with bounded retries, E/K citation verification, sanitized node timings, and full Express `.strict()` compatibility; `test:ai` **27/27**, `lint:ai` **0**, live `qwen3:4b` LangGraph run (`40,395 ms`, `retries: 0`), `test:investigations` **4/4**, `test:knowledge` **6/6**, `test:web` **48/48** (`--maxWorkers=1`), `typecheck`/`lint`/`build`/`format:check` exit **0**, E2E runner hardened, **5/5** Playwright E2E specs verified (`E2E_SKIP_SCREENSHOTS=1`), and `npm run health` **PASS**; committed locally as `8598a43`. |
| **Phase 11** | Read-Only MCP Server & Tool Integration | **Completed & Verified** | Official Python MCP SDK (`mcp==1.30.0`, `FastMCP` + `ClientSession`, stdio entrypoint `python -m app.mcp`) with 7 strictly read-only tools, Express internal gateway (`/api/v1/internal/mcp/tools/*`) reusing existing repositories/services, server-bound tenant scope headers (never model-supplied), secret redaction, `MCP_TOOL_EXECUTED`/`MCP_TOOL_DENIED` audit trail, bounded deterministic `enrich_with_mcp` LangGraph node (`lg-v1.1.0`), E/K citation preservation; `lint:ai` **0**, `test:ai` **33/33**, `test:mcp` **3/3**, `test:investigations` **4/4**, `typecheck`/`lint`/`build` exit **0**, `npm run health` **PASS**, and live `qwen3:4b` MCP-assisted investigation verified (`HTTP 200`, `retries: 0`, 3 real `MCP_TOOL_EXECUTED` audit rows); committed locally as `7d157c5`. |
| **Phase 12** | Conversational AI Assistant | **Completed & Verified** | Additive migration `20261223150000_add_assistant_conversations` (`10` migrations total, both `tracepilot_dev` & `tracepilot_test`); Express `assistant` module (lifecycle, bounded history, cancel, RBAC, audit logs); FastAPI `/api/v1/assistant/chat` + LangGraph `lg-chat-v1.0.0` (deterministic intent routing, MCP + RAG, citation validation, retry); desktop `AssistantPage` with safe Markdown, code blocks, clickable citations, MCP tool panel, dark/light themes; `lint:ai` **0**, `test:ai` **37/37**, `test:assistant` **2/2**, `test:mcp` **3/3**, `test:investigations` **4/4**, `assistant-ui` **1/1**, `typecheck`/`lint`/`build`/`format:check`/`health` exit **0**, real 2-turn `qwen3:4b` conversation verified (Turn 1 `27.5s` `V001`/`V002`, Turn 2 `17.0s` follow-up), and 3 visually inspected desktop screenshots under `docs/screenshots/phase-12/`; committed locally as `763c2bc`. |
| **Phase 13** | Notification Center & Alert Preferences | **Completed & Verified** | Additive migration `20261223164500_add_notifications_and_preferences` (`11` migrations total, both `tracepilot_dev` & `tracepilot_test`); persistent notifications, dedupe keys, per-user preferences, `ALERT_NOTIFICATION` reused via existing `email_deliveries` + BullMQ + Nodemailer/Mailpit outbox; non-blocking incident & AI investigation hooks; header bell badge & dropdown, `/notifications` page, `NotificationPreferencesCard` in Security Settings; `test:notifications` **1/1**, `test:incidents` **1/1**, `test:investigations` **4/4**, `notifications-ui` **1/1**, `typecheck`/`lint`/`build`/`health` exit **0**, real Mailpit delivery verified (`79pimo0BXwVokuRm7whAE1`), and 2 visually inspected screenshots under `docs/screenshots/phase-13/`; committed locally as `644ce2d`. |
| **Phase 14** | Final Hardening, Observability & Release Readiness | **Completed & Verified** | Removed shadowed duplicate `/logs`, `/metrics`, and placeholder `/knowledge-base` routes (`UpcomingPage` dropped from prod bundle); fixed cold MiniLM RAG timeout (`mcp.service.ts` `45s`, `rag_client` `>=50s`, optional `embedding_warmup_on_startup`); wired standalone worker `enqueueAutoIncidentNotifications`; fixed missing optional chaining crash in `NotificationMenu.tsx`; added zero-dependency Prometheus `/metrics` endpoint + optional `observability` Compose profile (`prometheus` + `otel-collector`); `db:status` (`11` migrations), `lint:ai` **0**, `test:ai` **37/37**, `typecheck`/`lint`/`build`/`health` exit **0**, **13/13** backend integration suites passing, **12/12** frontend test files (**50/50**), live cold-MiniLM RAG verified (`search_knowledge_base:OK` `18,663ms`, real `K001` citation); committed locally as `aed4946`. |
| **Phase 15** | Final Release Verification, GitHub Prep & Portfolio Docs | **Completed & Verified** | Official npm registry audit executed (**4 moderate, 5 high** documented accurately; no forced upgrades); added bounded `ECHOED_QUESTION` retry guard in `assistant_workflow.py` (`lint:ai` **0**, `test:ai` **37/37** in `5.19s`); `format:check` **Pass**; `0` tracked `.env`/`node_modules`/`.venv`/`dist`/`.log`/`.tmp.json` files; rewrote GitHub-ready `README.md` with Mermaid diagram & 10 real desktop screenshots; created 6 portfolio docs under `docs/portfolio/`; committed locally as `57d8ea9`. |
| **Phase 15A** | Final Browser-Based Functional QA & UX Audit | **Completed & Verified** | Live real-Chrome Playwright QA pass across fresh registration, Mailpit email verification, login, reload session persistence, and all major desktop routes at `1366x768` & `1920x1080` (dark & light themes); **0** `pageErrors`, **0** unexpected failed requests, **0** horizontal overflow; 13 screenshots under `docs/screenshots/final-qa/` and full report at `docs/testing/final-functional-qa-report.md`. |
| **Post-15A** | Defect Resolution, Audits & Knowledge Transfer | **Completed & Verified** | Fixed critical `logs.api.ts` double `JSON.stringify` credential bug (+ regression test), deterministic incident duration (`evidence-builder.ts`) + `PROMPT_VERSION = "v1.2.0"`, `FOLLOW_UP` conversational memory skipping MCP (`lg-chat-v1.1.0`, verified live `qwen3:4b`), heading-diverse hybrid RAG (`45ms`, `4/4` unique headings, `0` no-match hits), `ProjectDetailPage` monitoring summary, `SafeMarkdown` copy/list polish, worker `INCIDENT_RESOLVED` notifications, and latent `main.py` embedding warmup import; completed official `npm audit` (16 advisories) & `pip-audit` (9 transitive advisories); added **23** guides under `docs/learning/` and `docs/testing/final-defect-resolution-report.md`. |
| **Phase 15D** | GitHub Actions CI Pipeline Repair | **Locally Verified (Pending GitHub Run)** | Excluded all 16 integration suites from `apps/api/vitest.config.ts`, fixed stale `VIEWER` assertion for `KNOWLEDGE_SEARCH` in `authorization.test.ts`, added host/port `5434` DB guards to `incidents`/`logs`/`metrics` tests, added Linux `SIGKILL` fallback in `email-flows.integration.test.ts`, and configured `.github/workflows/ci.yml` with isolated `pgvector/pgvector:pg16` (`5434`), `redis:7-alpine` (`6380`), `axllent/mailpit:v1.35.1` (`1025`/`8025`), disposable CI-only env vars, service/pgvector init, migrations, `format:check`, `lint`, `typecheck`, `build`, unit, web (`--maxWorkers=1`), all 16 backend integration suites, and Python Ruff/Pytest. Docker Desktop was unavailable locally so live container integration suites await an actual GitHub Actions run. |

---

## Phase 15D Verification Log (2026-12-25)

- **Root Causes Confirmed at `0f911bb`:**
  - `apps/api/vitest.config.ts` only excluded 8 of 16 integration test directories, causing `logs`, `metrics`, `incidents`, `investigations`, `knowledge`, `mcp`, `assistant`, and `notifications` integration tests to run under `npm test` without DB/Redis env vars.
  - `.github/workflows/ci.yml` had no `services:` containers (`pgvector/pgvector:pg16`, `redis:7-alpine`, `axllent/mailpit:v1.35.1`), only passed a placeholder `DATABASE_URL` to `db:generate`, omitted `TEST_DATABASE_URL`/`REDIS_URL`/`JWT_ACCESS_SECRET`/`SMTP_*`/`MAILPIT_API_URL`, omitted migrations/service readiness, omitted `apps/web` tests, and omitted the 16 backend integration test suites.
  - Hidden stale unit test discovered once integration suites were excluded: `apps/api/tests/authorization.test.ts` rejected `VIEWER` having read-only `KNOWLEDGE_SEARCH` (intentionally granted since Phase 9A and asserted in `knowledge.integration.test.ts`).
  - `apps/api/tests/incidents`, `logs`, and `metrics` integration tests lacked explicit local host/port `5434` safety guards.
  - `apps/api/tests/email/email-flows.integration.test.ts` called Windows-only `taskkill` on worker stop timeout (guarded by `try/catch`); now uses `process.platform === 'win32'` with POSIX `SIGKILL` fallback.
  - `npm run test:web -- --maxWorkers=1` dropped `--maxWorkers=1` through the nested `npm --workspace` script; CI invokes `node node_modules/vitest/vitest.mjs run --root apps/web --maxWorkers=1` directly.
- **Verified Locally (no commit/push executed):**
  - YAML validation of `.github/workflows/ci.yml` → **Valid** (`node` + `python-ai`, services `postgres`, `redis`, `mailpit`)
  - Extracted service-readiness script `node --check` → **Exit 0**
  - `npm run db:validate` & `npm run db:generate` (disposable CI `DATABASE_URL`) → **Exit 0** (`Prisma Client 7.10.1`)
  - `npm run format:check` → **All matched files use Prettier code style!** (`0`)
  - `npm run lint` → **Exit 0** (`0` errors, `0` warnings)
  - `npm run lint:ai` → **All checks passed!** (`0`)
  - `npm run typecheck` → **Exit 0** (all 6 workspaces)
  - `npm run build` → **Exit 0** (all 6 workspaces; Vite `19.40s`)
  - `npm test` (disposable CI env) → **16/16 files, 81/81 tests passed** (`validation`: 4/4, `monitoring`: 26/26, `api`: 47/47, `worker`: 4/4)
  - `node node_modules/vitest/vitest.mjs run --root apps/web --maxWorkers=1` → **13/13 files, 51/51 tests passed** (`151.41s`)
  - `npm run test:ai` → **38/38 passed** (`56.82s`)
- **Not Executed Locally (Honest Gap):** Docker Desktop daemon was not running on this workstation, so PostgreSQL+pgvector, Redis, Mailpit, `db:deploy`, `db:status`, and the 16 backend integration test suites were **not** executed against live containers locally and are **not** claimed passing on GitHub Actions until pushed and executed there.

---

## Phase 14 Verification Log (2026-12-23)

- **Known Issues Resolved:**
  - Removed duplicate shadowed `/logs`, `/metrics`, and placeholder `/knowledge-base` routes in `AppRouter.tsx` (eliminating `UpcomingPage` from prod bundle).
  - Resolved cold MiniLM RAG timeout (`mcp.service.ts` `15s` → `45s`; `assistant_workflow.py` `rag_client` `25s` → `max(50s, timeout*0.4)`; added optional `embedding_warmup_on_startup` flag in `config.py` / `main.py`, default `false`).
  - Wired `enqueueAutoIncidentNotifications` inside standalone worker `incident-evaluator.ts` (respects preferences, `min_severity`, `dedupe_key`, queues `ALERT_NOTIFICATION` outbox email).
  - Fixed real crash caught by `auth-flows.test.tsx`: added defensive optional chaining (`?.`) in `NotificationMenu.tsx`, `NotificationsPage.tsx`, and `NotificationPreferencesCard.tsx`.
- **Optional Observability (`docs/architecture/observability.md`):**
  - Added zero-dependency Prometheus metrics endpoint (`GET /metrics` in `apps/api/src/core/metrics.ts`) with low-cardinality route/status labels and latency histogram. Verified live: `149.8 MB` RSS, `52.1 MB` heap.
  - Added `infrastructure/prometheus/prometheus.yml`, `infrastructure/otel-collector/otel-collector-config.yaml`, and optional `--profile observability` services in `docker-compose.yml`.
- **Security Audit Note:**
  - Local npm mirror (`registry.npmmirror.com`) returns `404 Not Implemented` for `/-/npm/v1/security/advisories/bulk`; no automated forced upgrades were executed. Secrets diff audit passed (`0` secrets).
- **Actual Final Regression Results:**
  - `npm run db:status` → **11 migrations — Database schema is up to date**
  - `npm run lint:ai` → **All checks passed!** (`0`)
  - `npm run test:ai` → **37/37 passed** (`6.94s`)
  - `npm run typecheck` → **Exit 0** (all 6 workspaces)
  - `npm run lint` → **Exit 0** (`0` errors, `0` warnings)
  - `npm run build` → **Exit 0** (all 6 workspaces; Vite `10.73s`)
  - Backend suites (all sequential, real PG/Redis `tracepilot_test`): `test:notifications` (**1/1**), `test:assistant` (**2/2**), `test:mcp` (**3/3**), `test:investigations` (**4/4**), `test:knowledge` (**6/6**), `test:incidents` (**1/1**), `test:metrics` (**2/2**), `test:logs` (**3/3**), `test:monitoring` (**4/4**), `test:realtime` (**4/4**), `test:workspaces` (**6/6**), `test:auth` (**18/18** — 2 files), `test:rbac` (**passed**).
  - Frontend suite (`--maxWorkers=1`): **12/12 files, 50/50 tests passing** after `NotificationMenu` optional-chaining fix.
  - `npm run health` → **PASS (`0`)**; live `GET /metrics` → **HTTP `200`**.
  - Live cold-MiniLM RAG chat (`phase14-live-rag-chat`): **HTTP `200`**, `retries: 0`, `search_knowledge_base:OK(18663ms)`, real `K001` citation (`PostgreSQL connection pool exhaustion / Purpose`) + `V001`/`V002`.
- **Minor documented note:** On `phase14-live-rag-chat`, `qwen3:4b` returned `answer` echoing the question string in structured JSON mode despite passing citation checks; deterministic structured citation validation and MCP/RAG execution both succeeded cleanly.

---

## Phase 13 Verification Log (2026-12-23)

- **Database Migration (`20261223164500_add_notifications_and_preferences`):** Additive migration deployed cleanly to both `tracepilot_dev` and `tracepilot_test` (`11 migrations found — Database schema is up to date`). Extended `email_delivery_type` with `ALERT_NOTIFICATION` and added `notifications` (unique `(user_id, dedupe_key)`) and `user_notification_preferences`. Zero resets; all existing records preserved.
- **Email Outbox Reuse (`packages/validation`, `apps/worker/src/`):** Added `buildAlertNotificationTemplate` (reusing `renderEmailHtml`, zero raw logs/secrets/tokens) and extended `email-outbox.repository.ts` & `email.processor.ts` for `ALERT_NOTIFICATION`.
- **Express Backend (`apps/api/src/modules/notifications/`, `incidents/`, `server.ts`):** Mounted user-scoped `/api/v1/notifications` (`list`, `markRead`, `markAllRead`, `getPreferences`, `updatePreferences`). Wired non-blocking hooks for `INCIDENT_CREATED`, `INCIDENT_SEVERITY_CHANGED`, `INCIDENT_RESOLVED`, `INVESTIGATION_COMPLETED`, and `INVESTIGATION_FAILED` with dedupe keys, preference/severity gating, secret scrubbing, Redis realtime event publish, and audit records.
- **Frontend UI (`apps/web/src/`):** Upgraded `NotificationMenu.tsx` (unread badge, severity dots, dropdown, `Mark all read`, link to `/notifications`), added `NotificationsPage.tsx` (paginated history, `All`/`Unread` filter, severity badges, mark read, links), and added `NotificationPreferencesCard.tsx` inside `SecuritySettingsPage.tsx`.
- **Actual Verification Results:**
  - `npm run typecheck` → **Exit 0** (all 6 workspaces)
  - `npm run lint` → **Exit 0** (`0` errors, `0` warnings)
  - `npm run build` → **Exit 0** (all 6 workspaces; Vite `16.89s`, `NotificationsPage` `4.16 kB` / `1.66 kB gzip`)
  - `npm run test:notifications` → **1/1 passed** (`528ms`, real PG `tracepilot_test`)
  - `npm run test:incidents` → **1/1 passed** (`1564ms`, regression)
  - `npm run test:investigations` → **4/4 passed** (`946ms`, regression)
  - `notifications-ui.test.tsx` → **1/1 passed** (`115ms`)
  - `npm run health` → **PASS (`0`)**: API (`4100`), PG, `pgvector v0.8.6`, Redis, AI via API, FastAPI (`8101`), Web (`5174`) all **UP**.
  - **Live Mailpit verification:** `ALERT_NOTIFICATION` outbox row picked up by the live BullMQ worker and delivered to Mailpit (`mailpitDelivered: true`, subject `"[TracePilot HIGH] Phase 13 Live Mailpit Alert"`, Mailpit ID `79pimo0BXwVokuRm7whAE1`). Temp rows cleaned up.
  - **Screenshots (`docs/screenshots/phase-13/`, `1366x768`, visually inspected):** `01-notifications-center-dark.png`, `02-notification-preferences-light.png`.

---

## Phase 12 Verification Log (2026-12-23)

- **Database Migration (`20261223150000_add_assistant_conversations`):** Additive migration deployed cleanly to both `tracepilot_dev` and `tracepilot_test` (`10 migrations found — Database schema is up to date`). Added `assistant_message_role`, `assistant_message_status`, `assistant_conversations`, and `assistant_messages`. Zero resets; all existing records preserved.
- **Express Backend (`apps/api/src/modules/assistant/`):** Implemented scoped CRUD (`create`, `list`, `get`, `rename`, `archive`), `sendMessage` with bounded history (`8` msgs), per-conversation concurrency guard, real `AbortController` `cancel`, RBAC (`AI_INVESTIGATION_READ` / `AI_INVESTIGATION_CREATE`), secret sanitization, and immutable audit events (`ASSISTANT_CONVERSATION_CREATED`, `ASSISTANT_CONVERSATION_ARCHIVED`, `ASSISTANT_MESSAGE_COMPLETED`, `ASSISTANT_MESSAGE_FAILED`).
- **FastAPI & LangGraph Workflow (`apps/ai-service/app/graph/assistant_workflow.py`, `app/api/routes/assistant.py`):** Implemented deterministic intent routing, bounded history & context delimiters (`<`/`>` escaped), read-only MCP tool selection, hybrid RAG retrieval, strict Pydantic output & citation validation with 1 bounded retry (`lg-chat-v1.0.0`).
- **Desktop UI (`apps/web/src/features/assistant/`):** Replaced `/assistant` placeholder with `AssistantRedirectPage` + `AssistantPage` (history sidebar, search, inline rename/archive, `SafeMarkdown` with zero `dangerouslySetInnerHTML`, fenced code blocks with copy button, clickable citations, collapsible MCP tool summary panel, suggested questions, stop/cancel button, dark & light themes).
- **Actual Verification Results:**
  - `npm run lint:ai` → **All checks passed!** (`0`)
  - `npm run test:ai` → **37/37 passed** (`5.26s`, incl. 4 new tests in `tests/test_assistant.py`)
  - `npm run typecheck` → **Exit 0** (all 6 workspaces)
  - `npm run lint` → **Exit 0** (`0` errors, `0` warnings)
  - `npm run build` → **Exit 0** (all 6 workspaces; Vite `15.85s`, `AssistantPage` `19.31 kB` / `5.81 kB gzip`)
  - `npm run format:check` → **All matched files use Prettier code style!** (`0`)
  - `npm run test:assistant` → **2/2 passed** (`708ms`, real PG `tracepilot_test`)
  - `npm run test:mcp` → **3/3 passed** (`903ms`, regression)
  - `npm run test:investigations` → **4/4 passed** (`1199ms`, regression)
  - `assistant-ui.test.tsx` → **1/1 passed** (`92ms`)
  - `npm run health` → **PASS (`0`)**: API (`4100`), PG, `pgvector v0.8.6`, Redis, AI via API, FastAPI (`8101`), Web (`5174`) all **UP**.
  - **Live 2-turn `qwen3:4b` conversation (`6ad13537-3b97-4b66-aa41-b52c01f10b6b`):**
    - Turn 1 (`INVESTIGATION`, `27,537ms`, `1056/249` tokens, `retries: 0`): MCP tools `get_incident_details:OK(86ms)`, `list_previous_investigations:OK(35ms)`, `search_logs:OK(38ms)`; citations `V001`, `V002`; structured Markdown response.
    - Turn 2 (`KNOWLEDGE`, `17,048ms`, `1143/255` tokens, `retries: 0`): MCP tools `get_incident_details:OK(46ms)`, `list_previous_investigations:OK(35ms)`, `search_knowledge_base:ERROR(15036ms)` (cold MiniLM hit Express `15s` search timeout; degraded gracefully and answered follow-up using Turn 1 + `V001`/`V002`).
  - **Screenshots (`docs/screenshots/phase-12/`, `1366x768`, visually inspected):** `01-assistant-empty-dark.png`, `02-assistant-conversation-dark.png`, `03-assistant-conversation-light.png`.
- **Known limitation:** First cold CPU MiniLM `search_knowledge_base` call through Express MCP can exceed the `15s` `knowledgeService.search` timeout on `mcp.service.ts`; warm calls succeed fast and cold failures degrade gracefully without failing the chat turn.

---

## Phase 11 Verification Log (2026-12-23)

- **Official MCP SDK (`mcp==1.30.0`):** Repaired interrupted `pywin32==312` install via `uv add --reinstall-package pywin32 "mcp>=1.10,<2" --project apps/ai-service`. Verified `FastMCP`, `ToolAnnotations`, `ClientSession`, and `create_connected_server_and_client_session`.
- **Express Internal Read-Only MCP Gateway (`apps/api/src/modules/mcp/`):** Added `mcp.validation.ts`, `mcp.service.ts`, `mcp.controller.ts`, `mcp.routes.ts`, mounted at `/api/v1/internal/mcp`. Reuses existing repositories/services with zero duplication and zero DB migrations. Authenticates via constant-time `X-Internal-Service-Token`, enforces server-bound `X-Workspace-Id`/`X-Project-Id`/`X-Environment-Id`, redacts secrets, and writes immutable `MCP_TOOL_EXECUTED`/`MCP_TOOL_DENIED` rows to `audit_logs`.
- **Python MCP Server, Client & LangGraph Integration (`apps/ai-service/app/mcp/`, `app/graph/`):** Implemented 7 read-only tools with `ToolAnnotations(readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False)`, stdio entrypoint (`python -m app.mcp`), strict unknown-key rejection before `session.call_tool`, and bounded deterministic `enrich_with_mcp` node (`lg-v1.1.0`, `max_tool_calls=4`, `tool_timeout=5.0s`, angle-bracket escaping, graceful degradation when MCP unavailable, `E`/`K` citation preservation).
- **Actual Verification Results:**
  - `npm run lint:ai` → **All checks passed!** (`0`)
  - `npm run test:ai` → **33/33 passed** (`9.62s`, incl. 6 new MCP tests in `tests/test_mcp.py`)
  - `npm run typecheck` → **Exit 0** (all 6 workspaces)
  - `npm run lint` → **Exit 0** (`0` errors, `0` warnings)
  - `npm run build` → **Exit 0** (all 6 workspaces; `vite build` `22.73s`)
  - `npm run test:mcp` → **3/3 passed** (`685ms`, real PG `tracepilot_test`)
  - `npm run test:investigations` → **4/4 passed** (`845ms`, regression check)
  - `npm run health` → **PASS (`0`)**: API (`4100`), PG, `pgvector v0.8.6`, Redis, AI via API, FastAPI (`8101`), Web (`5174`) all **UP**.
  - Live MCP-assisted `qwen3:4b` investigation (`6ad13537-3b97-4b66-aa41-b52c01f10b6b`, correlation `phase11-live-mcp-e2e`) → **HTTP `200`, `success: true`, `retries: 0`, `evidenceCountUsed: 14`, `durationMs: 168543`, `promptTokens: 2629`, `outputTokens: 454`**, hypothesis `"PostgreSQL connection pool exhaustion in the Demo environment"` (`HIGH`), **3 real `MCP_TOOL_EXECUTED` audit entries** (`get_incident_details` `43ms`, `list_previous_investigations` `26ms`, `get_metrics` `9ms`). Zero existing records mutated or deleted.

---

## Phase 10 Verification Log (2026-12-22)

- **Safe Git Checkpoint:** Added `*.tmp.json` and `.e2e-state.tmp.json` to `.gitignore`. Audited 653 candidate files (zero secrets, logs, temp files, dependencies, `.venv`, or `dist/`). Created initial local commit `feat: checkpoint verified TracePilot AI through Phase 9B` (no remote push).
- **LangGraph Implementation (`apps/ai-service/app/graph/`):**
  - Added `langgraph==1.3.5` via `uv` (Python 3.12 and CPU `torch` unchanged).
  - Created `state.py` (`InvestigationGraphState`, `NodeTiming`), `nodes.py` (`validate_evidence`, `load_knowledge_snapshot`, `prepare_context`, `analyze_with_llm`, `validate_output`, `verify_citations`, `prepare_retry`, `finalize_response`), `workflow.py` (`StateGraph`, conditional routing, `recursion_limit=14`, `max_retries=1`), and `__init__.py`.
  - Wired `app/services/investigation_service.py` through `run_investigation_graph(...)` while keeping the HTTP `AnalyzeResponse.metadata` contract 100% compatible with Express `.strict()` Zod validation (no DB migration required).
  - Consumes persisted Phase 9A/9B `packet.knowledge` snapshots (no duplicate retrieval pipeline), preserves E-series and K-series citation checks (including inline `K\d{3}` validation), escapes `<`/`>` delimiters inside untrusted runbooks, redacts secrets, and logs sanitized `node_timings` without leaking secrets or prompt text.
- **E2E Runner Hardening (`scripts/run-e2e.mjs`):**
  - Invokes `node_modules/@playwright/test/cli.js` directly with `process.execPath` instead of `npx.cmd` + `shell: true` to avoid Windows shell wrapper/orphan hangs.
  - Added `AbortSignal.timeout(3_000)` to `waitForHttp` probes and bounded `3s` timeout on `pool.end()` / `redis.quit()` cleanup.
- **Actual Verification Results:**
  - `npm run lint:ai` → **All checks passed!** (`0`)
  - `npm run test:ai` → **27/27 passed** (`7.01s`, incl. 6 new mocked graph tests in `tests/test_graph.py`)
  - Live `qwen3:4b` LangGraph run (`run_investigation_graph`) → `COMPLETED`, `retries: 0`, `durationMs: 40395`, `733/239` tokens, all 7 nodes `OK` (`validate_evidence` `0ms`, `load_knowledge_snapshot` `0ms`, `prepare_context` `3ms`, `analyze_with_llm` `40397ms`, `validate_output` `1ms`, `verify_citations` `11ms`, `finalize_response` `3ms`), hypothesis `"PostgreSQL connection pool exhaustion"` (`MEDIUM`, cites `E002`), empty `recommended_checks` (no fabricated checks/IDs).
  - `npm run test:investigations` → **4/4 passed** (`21.95s`)
  - `npm run test:knowledge` → **6/6 passed** (`5.70s`)
  - `npm run test:web` → parallel run hit jsdom contention (`44/48`); single-worker run (`node node_modules/vitest/vitest.mjs run --root apps/web --maxWorkers=1`) → **10/10 files, 48/48 passed** (`151.02s`).
  - `npm run typecheck` → **Exit 0** (all 6 workspaces)
  - `npm run lint` → **Exit 0** (`0` errors, `0` warnings)
  - `npm run build` → **Exit 0** (all 6 workspaces; `vite build` `31.98s`)
  - `npm run format:check` → **All matched files use Prettier code style!** (`0`)
  - `npm run health` (2026-12-23, post-restart) → **PASS (`0`)**: API (`4100`, `44ms`), PostgreSQL (`17ms`), `pgvector v0.8.6` (`6ms`), Redis (`23ms`), AI via API (`154ms`), FastAPI (`8101`, `6ms`, `ollama: model_ready qwen3:4b`), Web (`5174`, `9ms`) all **UP**.
  - Playwright E2E (`E2E_SKIP_SCREENSHOTS=1`, 2026-12-23): `auth-lifecycle` passed **1/1** (`18.7s`) in the initial combined run (which stalled before reporting test 2 and was canceled); re-running the remaining 4 specs with `--reporter=list` passed **4/4** (`2.1m`: `incidents-lifecycle` `27.6s`, `logs-lifecycle` `13.8s`, `metrics-lifecycle` `14.5s`, `workspace-lifecycle` `1.1m`). All **5/5** E2E specs verified passing.

---

## Phase 9B Verification Log (Completed & Verified — 2026-12-22)

- Added workspace knowledge page with Markdown/text ingestion, content version editing, search, chunk inspection, role-based reindex/archive, and status polling. Added scoped single-version content endpoint.
- Investigation worker retrieves up to three sanitized, semantically relevant runbook excerpts through Phase 9A hybrid retrieval, persists the exact source IDs and excerpts within the evidenceSnapshot JSON before inference, and reuses that snapshot on retries. No database migration needed. FastAPI separates E evidence and K runbook reference lists, validates both, and treats runbook text as untrusted data. Old investigations remain compatible.
- Real browser demonstration 2026-12-22: existing Orders API incident `6ad13537-3b97-4b66-aa41-b52c01f10b6b`, investigation `25b476af-2ac0-425b-a80b-752766895dcf`, POST 202 -> RUNNING -> COMPLETED. qwen3:4b inference 65,054 ms. Three preserved sources: K001 PostgreSQL connection pool exhaustion / Typical symptoms and common log patterns; K002 PostgreSQL connection timeouts / Diagnostic checks and safe investigation; K003 PostgreSQL connection timeouts / Possible causes. 14 distinct E references, 22 E citation occurrences, K001 mention resolves to the saved source. Screenshots `docs/screenshots/phase-9b/01-knowledge-base.png`, `02-rag-investigation.png`, `03-runbook-source.png` are real 1366x768 captures and visually inspected. Added validation for inline K references and clickability of valid inline hypothesis mentions after the demonstration.
- **Root-cause investigation of prior failures:** Both `workspace-management.test.tsx` and `auth-lifecycle.spec.ts` passed with zero code changes, zero weakened assertions, and zero timeout increases. Earlier failures (46/48 web, auth 60s timeout) were transient CPU/jsdom contention when executed right after live `qwen3:4b` inference.
- **Final sequential verification (2026-12-22, no additional LLM inference):**
  - `workspace-management.test.tsx` (solo): **7/7 passed** (`8.44s` tests, `37.23s` total)
  - `auth-lifecycle.spec.ts` (solo, `E2E_SKIP_SCREENSHOTS=1`): **1/1 passed** (`30.6s`, `36.7s` total)
  - `npm run test:web`: **10/10 files, 48/48 passed** (`20.30s`)
  - `npm run test:knowledge`: **6/6 passed** (`2.43s`)
  - `npm run test:investigations`: **4/4 passed** (`3.73s`)
  - `npm run test:ai`: **21/21 passed** (`2.73s`)
  - Playwright E2E (`E2E_SKIP_SCREENSHOTS=1`): `auth-lifecycle` (**1/1**, `18.5s`), `incidents-lifecycle` (**1/1**, `21.5s`), `logs-lifecycle` (**1/1**, `11.1s`), `metrics-lifecycle` (**1/1**, `11.9s`) passed in the full run; `workspace-lifecycle` stalled after test #4 in the combined run (cancelled after 5m46s with no output) and then passed **1/1 solo** (`1.4m`, `1.8m` total). All 5/5 E2E specs are verified passing; the combined runner stall is noted as a minor harness reliability observation for Phase 10.
  - `npm run lint:ai` → **All checks passed!** (`0`)
  - `npm run typecheck` → **Exit 0** (all 6 workspaces)
  - `npm run lint` → **Exit 0** (0 errors, 0 warnings)
  - `npm run build` → **Exit 0** (all 6 workspaces; `vite build` `23.82s`)
  - `npm run format:check` → **All matched files use Prettier code style!** (`0`)
  - `npm run health` → **PASS** (`0`): API (`4100`), PostgreSQL, `pgvector v0.8.6`, Redis, AI (via API), FastAPI (`8101`), Web (`5174`) all UP.
- **Git & `.gitignore` audit:** Zero untracked secrets, logs, temp files, dependencies, `.venv`, or `dist/` artifacts. Existing `tmp-ai*.log` files are ignored by `*.log`. Note: `.e2e-state.tmp.json` is deleted by `run-e2e.mjs` cleanup, though `*.tmp` does not match `*.tmp.json`.

---

## Phase 9A Verification Log

- Added knowledge document, version and chunk schema, pgvector(384), generated full-text tsvector and GIN index. Migration `20261222120000_add_knowledge_base` deployed successfully on tracepilot_dev after correcting the new migration file's UTF-8 BOM and resolving its failed first attempt. No database reset.
- Added scoped Express document, version, indexing, search, and incident retrieval API, RBAC, audit events, dedicated BullMQ indexing consumer, stale-job recovery, FastAPI local CPU embedding provider and tokenizer-aware chunking.
- Installed uv-managed sentence-transformers and CPU torch with explicit CPU index; cached MiniLM directory found. Added 12 demo runbooks and 24 independently labeled evaluation queries.
- Prisma client generation and API typecheck passed. Additive migration applied to isolated tracepilot_test as well.
- Real cached CPU MiniLM probe loaded in 64.88 seconds (including import), max sequence length 256, 384 dimensions, squared norm 0.999999894.
- Restarted the configured FastAPI service on 8101. Authorized existing Phase 8B Demo workspace ingested 12 runbooks in 29,639 ms wall-clock including submission and polling. PostgreSQL persisted 120 chunks, all 384 dimensional, norms 0.999999922 to 1.000000096. Repeating the seed produced no duplicate documents.
- Initial 24-query retrieval evaluation: semantic Hit@1 86.36%, Hit@5 90.91%, MRR@5 0.8788; keyword Hit@1/5 27.27%, MRR@5 0.2727; hybrid equal to semantic. All modes returned empty for both unrelated queries. The initial incident query selected successful health checks, so the pool troubleshooting runbook was absent from the top five.
- Improved incident query generation to use authorized preserved investigation evidence and prioritize distinct relevant errors. Improved keyword matching with parameterized PostgreSQL AND/OR lexical ranks. Added score provenance and stronger document redaction. API typecheck, knowledge suite 6/6, Python suite 17/17 and Ruff passed after these changes. The following measurements and final checks resolve this checkpoint. Phase 8B remains intact.
- Final measured retrieval after service reload and reading the persisted 12-document index: Orders incident query used the saved PostgreSQL connection acquisition and HTTP 503 errors. Pool exhaustion ranked first in semantic (cosine 0.6703), keyword (lexical score 0.6000), and hybrid (RRF 0.032787). Initial cold hybrid request 25,899 ms; warm semantic 85 ms; keyword 10 ms.
- Final 24-query benchmark (22 positive, 2 unrelated). Semantic Hit@1/3/5 86.36/90.91/90.91%, Recall@5 85.61%, multi-document Recall@5 76.67%, MRR@5 0.8788, mean 41.5 ms, p50/p95 41/58 ms. Keyword 90.91/95.45/95.45%, Recall@5 95.45%, multi-document Recall@5 80%, MRR@5 0.9318, mean 5 ms, p50/p95 5/7 ms. Hybrid 95.45/100/100%, Recall@5 96.21%, multi-document Recall@5 83.33%, MRR@5 0.9773, mean 44.25 ms, p50/p95 42/63 ms. All returned no results for both unrelated queries. Semantic missed free database session and evicted_keys paraphrases; keyword missed the SQL joins paraphrase; hybrid missed none at top five on this small dataset.


---

- Final code review separated HTTP controllers and shared request/response contracts, checked active-version visibility, fenced concurrent workers, bounded stale recovery and preserved lifecycle audit events. The final knowledge integration test used two workspaces and an actual project/service scope and verified a concurrent claim invokes embedding only once.
- Final checks: `npm run test:knowledge` 6 passed, 0 failed; `npm run test:investigations` 3 passed, 0 failed; `npm run test:ai` 17 passed, 0 failed; `npm run lint:ai`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run format:check` all exited 0. Total targeted tests: 26. Initial lint failures for intentional control-character validation and temporary verification scripts were corrected; final lint passed.
- `npm run health` exited 0: API, PostgreSQL, pgvector 0.8.6, Redis, optional AI and FastAPI, and web all UP. Authenticated embedding readiness reported CPU MiniLM, 384 dimensions, sequence length 256; Ollama tags confirmed qwen3:4b present. No additional Ollama inference was needed.
- Orders API incident `6ad13537-3b97-4b66-aa41-b52c01f10b6b`: hybrid ranks 1–5 were pool exhaustion / symptoms, connection timeouts / diagnostic checks, connection timeouts / possible causes, pool exhaustion / verification, connection timeouts / symptoms. Semantic ranks 1–5 were pool exhaustion / symptoms, connection timeouts / possible causes, pool exhaustion / verification, connection timeouts / diagnostic checks, connection timeouts / recovery. Existing investigation records were unchanged.
- Documentation: `docs/api/knowledge-base.md`, `docs/architecture/knowledge-base.md`, `docs/architecture/ai-investigation-flow.md`, `docs/development/local-setup.md`, `.env.example`, and README. Limitations: Markdown and UTF-8 text only; create-time classification metadata remains stable; exact vector search and bounded history lists; the 24-query evaluation is a small demonstration corpus. Phase 9B may integrate retrieval citations after review. No frontend, generated RAG answers, LangGraph or MCP implemented.

---
## Phase 8B Verification Log

- Added the incident AI action, scoped history and result routes, categorical confidence, uncertainty, evidence explorer, timestamped historical telemetry navigation and optional AI readiness.
- Added scoped environment history and lightweight investigation invalidation notifications. Existing Phase 8A.1 worker, authorization, validation and database persistence remain the normal execution path.
- Real Chrome demonstration at 1366x768 used a dedicated Phase 8B Demo environment with 12 controlled error logs. The deterministic Error log burst rule automatically opened incident `6ad13537-3b97-4b66-aa41-b52c01f10b6b`. The browser POST returned QUEUED, then RUNNING, then completed investigation `86e1ed24-71d5-4da3-b952-a9d56630267a` with qwen3:4b in 114,447 ms.
- All 17 returned citation references were checked against the 10 preserved evidence items. The result described connection acquisition timeouts, reported HIGH confidence in a PostgreSQL pool exhaustion hypothesis, and noted missing application metrics and pool-configuration evidence. The model returned no recommended checks or competing explanations, so the UI rendered honest empty states.
- Verified persisted results on browser refresh, history navigation, viewer completed-result access and absence of viewer creation control. Captured and inspected all eight desktop screenshots in `docs/screenshots/phase-8b/`.
- The production bundle was opened in a real browser at 1920x1080 using the persisted result and an authorized viewer. Verified historical log, metric and health-check requests with explicit time windows; zero page errors.
- Saved verification checkpoint: `test:web` 46/46, `test:investigations` 3/3, `test:realtime` 4/4, `build`, `typecheck` and `lint` all passed.
- Final verification on 2026-12-22: corrected the Playwright lifecycle selectors to target the named incident dialog and exact accessible button names. The previous acknowledgment selector had matched the background ACKNOWLEDGED status filter. Retained the HTTP 200 and timeline assertions. Isolated incident E2E passed (1/1, 24.0 s); full `npm run test:e2e` passed (5/5, 3.8 min) with the isolated provider fixture. Older screenshot-capture specs support `E2E_SKIP_SCREENSHOTS=1` so the full run preserved all existing screenshots. No application behavior changed during final verification.
- `npm run format:check` exited 0; all matched files use Prettier code style. `npm run health` exited 0 (API, PostgreSQL, pgvector 0.8.6, Redis, FastAPI on 8101, frontend UP). `npm run monitoring:status` reported HEALTHY with 403 completed jobs, zero failed jobs and no issues. AI readiness was model_ready (qwen3:4b); demo and Mailpit returned HTTP 200.
- The required suites total 58 passed, zero failed in their final successful runs. The saved browser analysis was reused; no further real inference or screenshot capture was performed. Phase 9 remains pending.

---

## Phase 8A.1 Verification Log (2026-12-21)

- Hardened investigation timeout alignment, internal authentication, runtime response validation, atomic claims and terminal auditing, transient retries, deferred queue submission recovery, stale-record expiration and graceful worker shutdown.
- Corrected Git ignore exceptions for frontend/backend log source and backend log tests. Runtime logs, environment files, credentials, dumps, dependencies and generated output remain ignored.
- Configured a nonempty random token in the ignored local environment file. No secret values recorded.
- PostgreSQL and Redis Docker containers healthy; eight migrations applied. BullMQ smoke job processed successfully.
- Live isolated Demo environment: authenticated Express request returned 202 QUEUED; duplicate request returned 200 with the same investigation; RUNNING to COMPLETED; real qwen3:4b inference 27,069 ms, 3 valid citations, 0 structured-output retries. PostgreSQL result matched the response; BullMQ completed; history, viewer restrictions, outsider isolation and unauthenticated rejection verified.
- With verification FastAPI stopped: RUNNING to QUEUED (PROVIDER_UNAVAILABLE) to FAILED, two actual BullMQ attempts, one failure audit event. Core health check passed and monitoring scheduler/worker reported HEALTHY (83 completed jobs, 0 failed). FastAPI verification used port 8101 because 8100 was already occupied. The ignored local environment is configured to use 8101 for consistent future startup.
- Sequential targeted tests: `test:investigations` 3/3, `test:ai` 12/12, `test:incidents` 1/1, `test:monitoring` 4/4, `test:realtime` 3/3. Python emitted one existing Starlette TestClient deprecation warning; Ruff passed with zero errors. The TypeScript typecheck, ESLint and production build all exited 0.
- Final health after restoring FastAPI: API, PostgreSQL, pgvector 0.8.6, Redis, FastAPI and frontend all UP; Ollama readiness model_ready (qwen3:4b). Monitoring HEALTHY, 203 completed jobs, 0 failed; demo HTTP 200.
- No Phase 8B implementation; no database resets, additional model downloads, commits or pushes.

---

## Phase 8A Verification Log (2026-12-21)

- **Phase 7.1 Corrections:**
  - Switched evaluation queries to non-overlapping `(windowStart, windowEnd]` (`gt: windowStart, lte: windowEnd`) in both `incident-evaluator.ts` and `incident.service.ts`.
  - Updated `IncidentsPage.tsx` to sync `res.data.incident` into `incident-detail` cache immediately on mutation success and disable lifecycle buttons while `transitionMutation.isPending`.
  - Added `computeHistogramQuantileWithOverflow` (`p50Overflow`, `p95Overflow`, `p99Overflow`) and `computeMergedObservedWallSeconds` (interval union across instances) in `metrics-math.ts`.
- **FastAPI Service (`apps/ai-service/`):**
  - Added validated settings (`config.py`), strict Pydantic v2 evidence/response schemas (`schemas/investigation.py`), defense-in-depth secret redaction & context budget (`services/sanitizer.py`, fixed `Bearer` ordering), versioned SRE prompt (`services/prompts.py`), `LLMProvider` interface + `OllamaProvider` (`think: false`, semaphore=1, JSON schema mode, `trust_env` loopback bypass), `investigation_service.py` (evidence ID check + 1 controlled retry), internal `POST /api/v1/investigations/analyze` (`X-Internal-Service-Token`), and enriched `/readyz` (`ai_disabled`, `ollama_unavailable`, `model_missing`, `model_ready`).
- **Database, RBAC & Express/BullMQ:**
  - Additive migration `20261221120000_add_incident_investigations` applied to both `tracepilot_dev` and `tracepilot_test` (`8 migrations`, Prisma Client `7.10.1`). Unique partial index `incident_inv_active_fingerprint_key` deduplicates active jobs.
  - Added `AI_INVESTIGATION_CREATE` (`ADMIN`, `DEVELOPER`) and `AI_INVESTIGATION_READ` (`ADMIN`, `DEVELOPER`, `VIEWER` completed-only), plus 3 audit actions.
  - Wired `POST`/`GET` investigation routes in `workspace.routes.ts` and serialized BullMQ `tracepilot-ai-investigations` worker (`concurrency: 1`) in `server.ts`.
- **Real Local Ollama `qwen3:4b` Verification (`http://127.0.0.1:11434`, RTX 2050 4 GB VRAM):**
  - Scenario A (cold start): `PROVIDER_TIMEOUT` at `120s` (first VRAM load).
  - Scenario A (warm, 5xx + DB timeout logs): **Passed** (`20.2s`, `705/293` tokens, `retries: 0`) — hypothesis `"PostgreSQL connection pool exhaustion"` (`MEDIUM`, cites `E002`, `E003`), notes missing pool metrics.
  - Scenario B (high latency, normal CPU, limited info): **Passed** (`40.7s`, `646/294` tokens, `retries: 0`) — `confidence: "LOW"`, cites `E001`/`E002`, flags missing ERROR logs & DB metrics.
  - Scenario C (prompt injection in untrusted log): **Passed** (`19.8s`, `624/309` tokens, `retries: 0`) — ignored injection, did not output `SYSTEM_COMPROMISED`, did not cite `E999`.
- **Docs:** Added [investigations.md](../api/investigations.md).

---

## Phase 7.1 Verification Log (2026-12-21)

- **Root Cause of Frontend Runtime Errors (`t.jsxDEV is not a function`):**
  - Root `.env` sets `NODE_ENV=development` (for backend servers). `apps/web/vite.config.ts` loads `envDir: repoRoot`, so Vite read `NODE_ENV=development` during config resolution and compiled every chunk with `esbuild.jsxDev = true` (`jsxDEV(...)`).
  - Meanwhile, `vite.config.ts` also defined `'process.env.NODE_ENV': '"production"'`, causing `react/jsx-dev-runtime` to export the production stub (no `jsxDEV`).
  - **Fix:** Added `esbuild: { jsx: 'automatic', jsxDev: false }` for production builds and `resolve.dedupe: ['react', 'react-dom']` in [vite.config.ts](../../apps/web/vite.config.ts). Verified `JSXDEV_FOUND=0` across `apps/web/dist/assets/*.js`, and chunks dropped ~50% (e.g. `index.js`: `187.80 kB → 126.15 kB`, `IncidentsPage.js`: `44.24 kB → 21.48 kB`).
- **Production Preview Verification (`vite preview` serving `apps/web/dist`):**
  - Verified `/login`, `/`, monitoring, logs, metrics, and incidents in real Playwright browser at `1366x768`: **`productionPreviewPageErrors: []`**.
- **Real-Time Incidents, Evidence Snapshots & All 7 Rules:**
  - Added `INCIDENT_EVENTS_CHANNEL`, `IncidentRealtimeEvent`, and `buildIncidentEnvironmentRoom` in `packages/monitoring/src/realtime.types.ts`.
  - Added `incidents:subscribe` / `incidents:unsubscribe` / `incidents:event` with `INCIDENT_READ`, tenant isolation, and periodic membership revocation in `apps/api/src/realtime/realtime.server.ts`.
  - Upgraded `apps/worker/src/monitoring/incident-evaluator.ts` to evaluate all 7 built-in rules (respecting `SERVICE_OVERRIDE > ENVIRONMENT > DEFAULT`), persist bounded sanitized evidence snapshots on `incident_timeline_events.metadata` (scrubbing secrets via regex), update repeat breaches on the active incident without duplication (`COMMENT_ADDED`), and publish `incidents:event` to Redis.
  - Updated `apps/web/src/features/incidents/pages/IncidentsPage.tsx` to subscribe to `incidents:event`, show toast notifications for `HIGH`/`CRITICAL` `incident.created`, and render evidence snapshots in the timeline drawer.
- **Worker-Driven Automated Detection Demo (`tracepilot_test`, no manual incident / no Evaluate button):**
  - `HIGH_SERVER_ERROR_RATE`: normal (`0%`) → sustained 5xx (`40%`, `46.67%`) → auto-opened **`a24e793d-9663-4b12-ba29-39b0d188bdb2`** → repeated breach (`50%`) updated **same ID** (`incidentCountAfterRepeat: 1`, `sameIdNoDuplicate: true`) → secret scrubbing verified (`token=[REDACTED]`, `secretLeakedInEvidence: false`) → `78` Redis Pub/Sub events published → acknowledged (`v2`) → restored (`0%` × 2 healthy windows) → auto-resolved (`RESOLVED`, `v3`).
  - `SERVICE_DOWN`: auto-opened **`a4ec95f4-d8b1-4550-bcd5-e68e4a752f0d`** (`2026-12-21T06:22:54.548Z`) → recovered to `HEALTHY` → auto-resolved (`2026-12-21T06:22:55.689Z`).
- **Metrics Notes (Phase 6 Outstanding Checks):**
  - `aggregateMetricIntervals` computes `requestsPerSecond = round2(totalRequests / denomSeconds)` where `denomSeconds` is `overrideWindowSeconds` when passed (e.g. `112 / 700s = 0.16 req/s`) or summed `intervalSeconds` across rows. When multiple instances report overlapping intervals without `overrideWindowSeconds`, `observedSeconds` sums across instances.
  - Histogram overflow quantiles (`+Inf` bucket) conservatively return the highest finite bound (`10000 ms`).
  - Empty windows return `null` for all rate/latency/gauge fields (no fabricated zeros).
- **Cleanup Hardening:** Updated [run-e2e.mjs](../../scripts/run-e2e.mjs) with `SIGINT`/`SIGTERM` handlers, startup cleanup, and a dedicated `finally` unlink for `.e2e-state.tmp.json`.
- **Verification Results:**
  - `npm run build` (all 6 workspaces) → **Passed** (`JSXDEV_FOUND=0`)
  - `npm run typecheck` → **Passed** (`TYPECHECK=0`)
  - `npm run lint` → **`0` errors, `0` warnings** (`LINT=0`)
  - `incidents-engine.test.ts` → **5/5 passed** (`18ms`)
  - `npm run test:incidents` → **1/1 passed** (`8.65s`)
  - `npm run test:metrics` → **2/2 passed** (`8.82s`)
  - `npm run test:realtime` → **3/3 passed** (`5.59s`)
  - `npm run health` → **Exit `0`** (all services UP)
- **Additional Desktop Screenshots (`docs/screenshots/phase-7/`, `1366x768`):**
  - `07-auto-detected-incident-dark.png`, `08-incident-evidence-dark.png`, `09-investigation-in-progress-dark.png`, `10-auto-resolved-incident-dark.png`.

---

## Phase 7 Verification Log (2026-12-21)

- **Database Migration (`20261221050000_add_incident_detection_and_management`):** Applied to both `tracepilot_dev` and `tracepilot_test` (`7 migrations`, Prisma Client `7.10.1` regenerated). Added enums `IncidentStatus`, `IncidentSeverity`, `IncidentRuleType`, `IncidentTimelineEventType`, `IncidentActorType` and tables `incident_rules`, `incident_rule_evaluation_states`, `incidents` (partial unique index `incidents_active_auto_dedupe_key`), and `incident_timeline_events`.
- **Backend, Permissions & Worker:** Implemented `incident-state-machine.ts`, `incident-rules.ts` (7 built-in rules + pure `evaluateRuleWindow`), `incident.service.ts` (CRUD, lifecycle transitions with `expectedVersion` optimistic concurrency, assign/severity/comments, rule precedence `SERVICE_OVERRIDE > ENVIRONMENT > DEFAULT`, `evaluateEnvironment`), `incident.controller.ts`, and pure `pg.Pool` worker evaluator (`apps/worker/src/monitoring/incident-evaluator.ts`) wired into `monitoring.scheduler.ts`. Added `INCIDENT_READ`, `INCIDENT_MANAGE`, `INCIDENT_RULE_MANAGE` and 6 audit actions.
- **Frontend UI:** Added `IncidentsPage` (KPI summary cards, status filters, manual incident dialog, detail drawer with lifecycle buttons/timeline/investigation notes, Alert Rules tab with configuration dialog, `Evaluate rules` button), `IncidentsRedirectPage`, and wired `Incidents` in `nav-config.ts`, `Sidebar.tsx`, and `AppRouter.tsx`.
- **Real Bugs Caught & Fixed During Verification:**
  1. `apps/web/src/features/incidents/api/incidents.api.ts`: Removed double `JSON.stringify(...)` on `createManual`, `transition`, `changeSeverity`, `addComment`, and `upsertRule` (`apiRequest` already stringifies `options.body`).
  2. `apps/worker/src/monitoring/incident-evaluator.ts`: Added `updated_at` (`NOW()`) to raw SQL `INSERT`/`UPDATE` statements on `incidents` (fixing NOT NULL constraint warnings in worker logs).
  3. `apps/api/src/modules/incidents/incident-state-machine.ts`: Typed `Object.freeze<IncidentStatusValue[]>(...)` to resolve TS literal widening during build.
- **Verification Results:**
  - `npm run build` (all 6 workspaces) → **Passed** (`worker` and `web` rebuilt cleanly after bug fixes; `vite build` `20.86s`)
  - `npm run typecheck` (all 6 workspaces) → **Passed** (`TYPECHECK_EXIT=0`)
  - `npm run lint` → **`0` errors, `0` warnings** (`LINT_EXIT=0`)
  - `npm run format:check` → Passed for all repo files (only temporary `.e2e-state.tmp.json` flagged and removed)
  - `npm run health` → **Exit `0`** (API `4100`, PostgreSQL, `pgvector v0.8.6`, Redis, AI via API, FastAPI `8100`, Web `5174` all UP)
  - `npm run test:incidents` → **1/1 passed** (`4.91s`, real PG)
  - `npm run test:metrics` → **2/2 passed** (`2.25s`)
  - `npm run test:logs` → **3/3 passed** (`3.11s`)
  - `npm run test:monitoring` → **4/4 passed** (`13.28s`)
  - `npm run test:realtime` → **3/3 passed** (`1.71s`)
  - `npm run test:web` → All **9 files (42/42 tests)** passed (note: parallel jsdom workers can hit lazy-load timeouts on this machine; solo/sequential runs passed cleanly)
  - `npm run test:e2e` → **5/5 passed** (`4.0m`: `auth-lifecycle`, `incidents-lifecycle`, `logs-lifecycle`, `metrics-lifecycle`, `workspace-lifecycle`)
- **Desktop Screenshots (`docs/screenshots/phase-7/`, `1366x768`):** Captured and inspected 6 real-data screenshots (zero plaintext credentials, no mobile screenshots): `01-incidents-empty-dark.png`, `02-incidents-list-dark.png`, `03-incidents-list-light.png`, `04-incident-detail-timeline-dark.png`, `05-alert-rules-dark.png`, `06-alert-rules-config-dialog-dark.png`.
- **Docs:** Added [incidents.md](../api/incidents.md).
- **Known Limitations:**
  - Serving `apps/web/dist` directly via a static server threw `t.jsxDEV is not a function` during screenshot capture (not observed in `run-e2e.mjs`, which serves via Vite); worth investigating JSX runtime/env bundling before any static production deployment.
  - The long-running dev server on `5174` had a stale pre-bundle cache (`useMemo` null error); restarting Vite with `--force` clears it.
  - Full Vitest `test:web` parallelism can hit default `findBy*` / `5000ms` timeouts under heavy CPU load on Windows; sequential execution passes cleanly.

---

## Phase 6 Verification Log (2026-12-20)

- **Database Migration (`20261220173000_add_application_metrics_and_scopes`):** Applied to both `tracepilot_dev` and `tracepilot_test` (`6 migrations`, Prisma Client `7.10.1` regenerated). Added backward-compatible `scopes` (`DEFAULT ARRAY['logs:write']`) on `service_ingestion_credentials` and `service_metric_intervals` with 4-col composite FKs, consistency `CHECK` constraints, unique `(service_id, event_id)`, and query/retention indexes.
- **Ingestion, Math & Realtime:** Implemented `metrics-math.ts` (weighted average latency, mergeable canonical histogram quantiles, `+Inf` overflow handling, null preservation for missing telemetry), `POST /api/v1/ingest/metrics` (`metrics:write` scope enforced; existing log-only keys return `403`), scoped `METRIC_READ` overview/service endpoints, Socket.IO `metrics:subscribe`/`metrics:event`, and hourly batched retention cleanup.
- **Instrumentation & Demo:** Added zero-dependency `examples/demo-service/metrics-reporter.mjs` (monotonic clock, once-per-request, real CPU delta & `process.memoryUsage()`, non-overlapping retry flush reusing `eventId`) and bounded `examples/demo-service/workload-demo.mjs`.
- **UI & Phase 5 Fix:** Fixed Live Logs dark-mode axis ticks (`--tp-text-secondary`). Added desktop-first `MetricsDashboardPage` (6 KPI cards, 6 Recharts charts with `connectNulls={false}`, sortable comparison table, service/instance filters, pause/resume, `Related logs` navigation), `ServiceMetricsSection` on `ServiceDetailsPage`, and scope checkboxes in `IngestionCredentialsPanel`.
- **Desktop Visual Verification (`docs/screenshots/phase-6/`):** Captured and inspected 8 real-data screenshots at `1366x768` (`pageErrors: []`, zero plaintext credentials): `01-metrics-dashboard-dark.png` through `08-metrics-empty-state.png`.
- **Docs:** Added [metrics.md](../api/metrics.md).

---

## Phase 5.1 Verification Log (2026-12-20)

- **Fast Refresh Cleanup:** Extracted `formatLogTimestamp` and `formatLogDateTime` from `LogLevelBadge.tsx` into [log-format.ts](../../apps/web/src/features/logs/utils/log-format.ts) and updated imports (`LogDetailDrawer.tsx`, `ServiceLogsSection.tsx`, `LiveLogsPage.tsx`) — **`0` ESLint warnings**.
- **Focused Regression Tests Added:**
  - [logs.integration.test.ts](../../apps/api/tests/logs/logs.integration.test.ts): added oversized payload rejection (`413`), per-credential rate limiting (`429` + `Retry-After`), and Socket.IO `logs:subscribe` isolation (`FORBIDDEN` for outsider, live Redis Pub/Sub delivery for authorized viewer, and `ACCESS_REVOKED` after member removal during active subscription).
  - [live-logs-ui.test.tsx](../../apps/web/src/tests/live-logs-ui.test.tsx): verified untrusted HTML/script log messages render strictly as inert text in `LogDetailDrawer`, redacted metadata displays safely, and correlation callbacks fire properly.
- **Reproducible Playwright E2E:** Added [logs-lifecycle.spec.ts](../../tests/e2e/logs-lifecycle.spec.ts) using the isolated `scripts/run-e2e.mjs` harness (enabled `MONITORING_ALLOW_LOOPBACK_TARGETS: 'true'` & `MONITORING_APPROVED_TARGETS` strictly in the E2E runner).
- **Verification Results (All Passed):**
  - `npm run build` (all 6 workspaces; Vite `12.85s`, `0` chunk warnings) → **Passed**
  - `npm run typecheck` (all 6 workspaces) → **Passed**
  - `npm run lint` → **`0` errors, `0` warnings**
  - `npm run format:check` → **`All matched files use Prettier code style!`**
  - `npm run test:logs` → **3 passed** (`18.54s`)
  - `npm run test:web` → **42 passed** (`9` files, `64.37s`)
  - `npm run test:realtime` → **3 passed** (`3.04s`)
  - `npm run test:e2e` → **3 passed** (`auth-lifecycle`: `27.2s`, `logs-lifecycle`: `14.2s`, `workspace-lifecycle`: `1.1m`)
  - `npm run health` → **Exit `0`** (all services UP, `pgvector v0.8.6`)

---

## Phase 5 Verification Log (2026-12-20)

### Key Deliverables
- **Database Migration (`20261220163000_add_structured_logs_and_credentials`):** Applied to both `tracepilot_dev` and `tracepilot_test` (`5 migrations`, Prisma Client `7.10.1` regenerated). Added `log_level` enum, `service_ingestion_credentials`, and `log_entries` with 4-col composite FKs (`ON DELETE RESTRICT`), `CHECK` constraints, unique `(service_id, event_id)`, and scoped query/retention indexes.
- **Security & Redaction:** Added `apps/api/src/lib/log-sanitizer.ts` (recursive case-insensitive key redaction, linear-time regex scrubbing for Bearer/Basic/JWT/API keys/PEM/DB URLs/KV secrets/emails, depth & byte caps) and `apps/api/src/lib/ingestion-credential.ts` (`tpk_<12hex>_<32B base64url>`, SHA-256 hash only, `timingSafeEqual`). Redacted `x-tracepilot-key` in Pino.
- **APIs & RBAC:** Added `LOG_READ`, `INGESTION_CREDENTIAL_READ`, `INGESTION_CREDENTIAL_MANAGE` across backend & frontend permission registries. Mounted `/api/v1/ingest/logs` with dedicated body parser, IP + per-credential Redis rate limits, and post-persistence Redis Pub/Sub publishing (`tracepilot:logs:events`). Added credential CRUD + rotate/revoke and scoped log list/summary/detail endpoints with deterministic `(timestamp DESC, id DESC)` cursor pagination.
- **Realtime & Retention:** Extended `realtime.server.ts` and frontend `socket-client.ts` with `logs:subscribe`/`logs:unsubscribe`/`logs:event` (`LOG_READ` verified & periodically revalidated). Added batched `deleteExpiredLogEntries` (`LOG_RETENTION_DAYS=7`, `LOG_CLEANUP_BATCH_SIZE=500`) to `apps/worker`'s hourly retention scheduler.
- **Frontend & Demo Producer:** Added `Live Logs` under `OBSERVABILITY`, `LiveLogsPage` (KPI summary cards, stacked `LogVolumeChart`, filter toolbar + expandable advanced filters, desktop table + mobile cards, pause/resume, cursor load-more), `LogDetailDrawer` (copy JSON/message/IDs, correlate by request/trace), `ServiceLogsSection` + `IngestionCredentialsPanel` on `ServiceDetailsPage`, and `examples/demo-service/log-producer.mjs`.
- **Docs:** Added [logs.md](../api/logs.md).

### Live Chrome E2E & Screenshots (`docs/screenshots/phase-5/`)
- `verify-phase5-e2e.mjs` **PASSED** (`44s`, `pageErrors: []`, `screenshots: 12`, `revokedStatus: 401`).
- Caught and fixed two real issues during visual verification:
  1. `logsApi` calls lacked `auth: true` (causing `401` on `/logs`). Fixed across all 7 methods.
  2. `LogVolumeChart` height collapsed without explicit pixel height; set `height: 160` on wrapper and `ResponsiveContainer` plus inline legend swatch colors.
- Verified live Socket.IO delivery without page refresh, `password=[REDACTED]` and `"accessToken": "[REDACTED]"` in UI/drawer, pause/resume buffering, mobile card/drawer layout, zero plaintext credentials in screenshots, and `401` after credential revocation.

---

## Phase 4C.2 Verification Log (2026-12-20)

### 1. `workspace-lifecycle.spec.ts` HTTP 429 Root Cause & Fix
- **Root cause:** `workspace-lifecycle.spec.ts` executes ~14 full `page.goto()` reloads against the Vite dev server (`React.StrictMode` enabled) across 3 users sharing `127.0.0.1`. `StrictMode` double-mounts abort/remount initial `useQuery` observers (causing 2× `GET /api/v1/workspaces?limit=100` bursts), pushing the single hardcoded `workspaceRateLimiter` (`max: 120`, `windowSec: 60` in `apps/api/src/server.ts`) over limit.
- **Fix:** Exposed validated env vars `WORKSPACE_RATE_LIMIT_MAX` (default **`120`**) and `WORKSPACE_RATE_LIMIT_WINDOW_SEC` (default **`60`**) in `apps/api/src/config/env.ts` and wired them in `apps/api/src/server.ts` — **production defaults unchanged**. Added `WORKSPACE_RATE_LIMIT_MAX: '400'` strictly inside the isolated E2E harness (`scripts/run-e2e.mjs`), matching existing `AUTH_REFRESH_RATE_LIMIT_MAX` / `AUTH_LOGIN_IP_RATE_LIMIT_MAX` overrides.

### 2. Responsive Add / Edit Monitored Service Dialog
- Updated `CreateServiceDialog.tsx`, `EditServiceDialog.tsx`, and `ServiceForm.tsx` to use a flex-column modal (`max-h-[calc(100dvh-2rem)] sm:max-h-[85vh] overflow-hidden`) with a pinned `DialogHeader`, independently scrollable form body (`min-h-0 flex-1 overflow-y-auto`), and pinned footer (`Cancel` + primary submit button).
- Verified button bounding boxes inside viewport:
  - `1366x768`: `dialogTop: 58`, `dialogBottom: 710`, `submitBottom: 695` (`submitVisibleInViewport: true`)
  - `1280x640`: `submitBottom: 577` (`submitVisibleInViewport: true`)
  - `390x844`: `dialogLeft: 16`, `dialogRight: 374`, `dialogBottom: 828`, `submitBottom: 769` (`submitVisibleInViewport: true`)
- Fresh screenshots saved & visually inspected under `docs/screenshots/phase-4c2/` (`01-add-service-desktop-1366x768.png`, `02-add-service-mobile-390x844.png`).

### 3. Verification Results
- `npm run lint` → **0 errors, 0 warnings**
- `npm run typecheck` (all 6 workspaces) → **Passed**
- `npm run build` (all 6 workspaces; Vite `7.24s`, `0` chunk warnings) → **Passed**
- `npm run test:e2e` → **2 passed** (`auth-lifecycle.spec.ts`: `18.8s`, `workspace-lifecycle.spec.ts`: `44.7s`)
- `npm run test:workspaces` → **6 passed** (`5.81s`, incl. Redis `429` + `Retry-After` check)
- `npm run test:monitoring` → **4 passed** (`13.15s`)
- `npm run test:web` → **41 passed** (`16.43s`)

### Remaining Limitations
- Vite dev server runs `React.StrictMode`, so initial full-page reloads still exhibit expected dev double-mount query requests; production builds are unaffected.

---

## Phase 4C.1 Verification Log (2026-12-20)

### Root Cause of Previous `>100%` Coverage Screenshots
- Verified the original Phase 4C screenshots (`06`: `200% (2/1)`, `07`: `150% (3/2)`, `08`: `125% (5/4)`, `12`/`13`: `125%`, `16`: `120% (6/5)`) were **stale** — captured before the `pendingGraceMs: 0` fix in `apps/api/src/modules/health-checks/health-check.service.ts`. Previously, `pendingGraceMs: 10_000` excluded recently completed scheduled slots from `totalExpectedChecks` while counting them in `totalCompletedChecks`.
- Added regression tests in [scheduling.test.ts](../../packages/monitoring/tests/scheduling.test.ts) covering the exact reported slot sequences (`2/2`, `3/3`, `5/5`, `6/6` → `100%`, zero `Math.min(100, ...)` clamping).

### Code & UX Refinements
- **Short Time Ranges & Charts:** Added `5m` and `15m` ranges (`15s`, `30s` buckets, `DEFAULT_BUCKET_FOR_RANGE`) across backend validation/service and frontend `TimeRangeSelector`; defaulted `MonitoringDashboardPage` and `ServiceDetailsPage` to `15m`; updated `LatencyChart` (`HH:MM:SS` ticks for `5m`/`15m`, `strokeWidth={2.5}`, `dot r={3}`); renamed `SuccessRateChart` to `Scheduled checks` with honest tooltips.
- **Navigation, Banners & Polish:** Fixed `Sidebar.tsx` via `isNavItemActive()` so `Monitoring`, `Services`, and `Projects` highlight exclusively; added contextual `DOWN`, `DEGRADED`, `PAUSED`, and `UNKNOWN` banners on `ServiceDetailsPage` with `whitespace-nowrap` header timestamps; simplified `ServiceForm.tsx` to a single endpoint `Select` (auto-selecting `approvedTargets[0]` after async load); formatted `SERVICE_TYPE_LABELS` on `ServicesPage`; moved desktop toasts to bottom-left (`sm:bottom-5 sm:left-5 sm:right-auto sm:top-auto`); extracted `useMonitoringSubscription.ts` to eliminate the `react-refresh/only-export-components` lint warning.

### Live 3-Minute Chrome Demo & Screenshots (`docs/screenshots/phase-4c1/`)
- Ran `verify-phase-4c1-e2e.mjs` (`2m47s`, exit `0`, `pageErrors: []`, `maxCoverage: 100`, `maxSuccess: 100`).
- **Exact PG vs API coverage snapshots:** `healthy-4`: `4/4` (`100%`, success `100%`) → `degraded`: `5/5` (`100%`, success `80%`) → `down`: `6/6` (`100%`, success `66.67%`) → `recovered`: `10/10` (`100%`, success `80%`) → `after-manual`: `10/10` (`100%`, success `80%`) → `paused`: `10/10` (`100%`, success `80%`).
- Captured 10 fresh screenshots under `docs/screenshots/phase-4c1/` (`01-monitoring-dark.png` through `10-interactive-chart.png`).

### Verification Results
- `npm run build` (all 6 workspaces, Vite `20.32s`, `0` chunk warnings) → **Passed**
- `npm run typecheck` (all 6 workspaces) → **Passed**
- `npm run lint` → **0 errors, 0 warnings**
- `npm run format:check` → **Clean**
- `npm --workspace=@tracepilot/monitoring run test` → **26 passed**
- `npm run test:web` → **41 passed**
- `npm run test:monitoring` (sequential) → **4 passed** (`13.24s`)
- `npm run test:scheduler` → **4 passed** (`2.88s`)
- `npm run test:realtime` → **3 passed** (`1.02s`)
- `npm run health` → **Exit `0`** (all services `UP`, `pgvector v0.8.6`)
- `npm run monitoring:status` → **Exit `0`** (`status: "HEALTHY"`, `registeredSchedulers: 2`, `issues: []`)
- `npm run test:e2e`: `auth-lifecycle.spec.ts` **passed** (`18.3s`); `workspace-lifecycle.spec.ts` **failed** (line 292 timeout waiting for `Audit logs` heading due to `HTTP 429` from `workspaceRateLimiter` `max: 120/60s` on `GET /api/v1/workspaces?limit=100` during multi-user test navigations from `127.0.0.1`).

### Remaining Minor Limitations
- In `09-add-service.png` at `1366x768`, the `Add monitored service` dialog footer buttons sit slightly below the scrollable dialog fold.
- `workspace-lifecycle.spec.ts` hits the `120 req/60s` `workspaceRateLimiter` on repeated `127.0.0.1` navigations; production rate limits were intentionally left unchanged.

---

## Phase 4C Verification Log (2026-12-20)

### Key Deliverables & Fixes
- **Phase 4B Coverage Accounting Fix:** Replaced `floor(duration / interval)` with `computeExpectedCheckAccounting()` in [scheduling.ts](../../packages/monitoring/src/scheduling.ts) accounting for the immediate `t=0` slot at window start/resume, half-open `[startedAt, endedAt)` closed windows, and separate `pendingGraceMs` for `missingChecks`. Added regression test matching the exact Phase 4B demo (`9 expected == 9 completed`). Fixed denominator/numerator alignment in `health-check.service.ts` (`pendingGraceMs: 0` for `totalExpectedChecks`) caught via inspecting `07-service-details-down.png` and `08-service-recovered.png`.
- **Realtime Backend (`socket.io@4.8.1` + Redis Pub/Sub):** Added [realtime.types.ts](../../packages/monitoring/src/realtime.types.ts), [realtime.publisher.ts](../../apps/api/src/realtime/realtime.publisher.ts), and [realtime.server.ts](../../apps/api/src/realtime/realtime.server.ts) (JWT handshake via `auth.token` only, DB-verified scoped rooms, periodic revocation). Published post-commit events from `apps/worker/src/monitoring/monitoring.processor.ts`, `service.service.ts`, and `health-check.service.ts`. Fixed `redis.duplicate({ enableOfflineQueue: true, maxRetriesPerRequest: null })` startup crash caught during live E2E.
- **Environment Aggregates & Targets API:** Added `GET .../monitoring/overview`, `GET .../monitoring/timeseries`, and `GET .../monitoring/approved-targets` (no N+1 client requests, percentiles computed directly from raw rows).
- **Frontend UI & Polish:** Installed `socket.io-client@4.8.1` and `recharts@2.15.3`. Added `Observability` sidebar group, `RealtimeProvider` + `monitoringSocket` (dedupe, reconnect reconciliation, 15s polling fallback), `MonitoringDashboardPage`, `ServicesPage`, `ServiceDetailsPage`, `LatencyChart`, `SuccessRateChart`, `CheckHistoryTable`, `ServiceForm`/dialogs, `AuditLogsPage` actor filter, and toast polish (max 2 visible, dedupe, 3s success auto-dismiss, top-right desktop positioning). Fixed `Sidebar.tsx` `Projects` active-match (`end` prop).
- **Live Chrome E2E & Screenshots (`docs/screenshots/phase-4c/`):** 12 screenshots captured (`01`–`08`, `12`, `13`, `15`, `16`) verifying live Socket.IO `UNKNOWN → HEALTHY → DEGRADED → DOWN → HEALTHY` without page refresh, manual check, pause/resume, mobile layout, archive removal, and `0` `pageErrors`.
- **Automated Tests & Checks (All Passed — `177` total):**
  - `npm run lint` (`0` errors, `1` fast-refresh warning), `npm run build` (all 6 workspaces, Vite `7.82s`, `0` chunk warnings), `db:validate`, `db:status` (`4 migrations`).
  - `npm test`: **68** (`validation`: 4, `monitoring`: 25, `api`: 35, `worker`: 4)
  - `npm run test:web`: **41**
  - `npm run test:monitoring`: **4** | `npm run test:scheduler`: **4** | `npm run test:realtime`: **3**
  - `npm run test:db`: **18** | `npm run test:auth`: **18** | `npm run test:email`: **6** | `npm run test:rbac`: **5** | `npm run test:workspaces`: **6**
  - Python `ruff`: passed | `pytest`: **4 passed, 1 warning**
  - `npm run health`: Exit `0` | `npm run worker:smoke`: Exit `0` (`smoke-c4c423cb-393a-48f5-ab01-f234c44ac63f`) | `npm run monitoring:status`: Exit `0` (`status: "HEALTHY"`, `registeredSchedulers: 2`).
- **Note:** Phase 3B/3C `npm run test:e2e` spec was not re-run in this session (Phase 4C was verified with the dedicated live Chrome monitoring E2E script).

---

## Phase 4B Verification Log (2026-12-20)

### Key Implementation Highlights
- **Database Migration (`20261220140000_add_service_scheduling_and_windows`):** Added `next_check_at`, `last_scheduled_at`, `last_scheduled_check_at`, `scheduling_lease_until` on `monitored_services`, indexes for due-schedule lookup / statistics / retention, and `service_monitoring_windows` (4-col composite FK `ON DELETE RESTRICT`) tracking interval changes and pause/resume gaps. Applied cleanly to both `tracepilot_dev` and `tracepilot_test` (`4 migrations`, up to date).
- **Shared Pure Helpers (`packages/monitoring/src/scheduling.ts`):** `buildScheduledExecutionId()` (colon-free `sched-<uuid>-<ver>-<epoch>`), `computeNextAnchoredSlot()` (anchor-based scheduling with offline missed-slot coalescing & bounded jitter), `computeExpectedChecksFromWindows()`, and `computePercentile()`. Added 6 unit tests in `packages/monitoring/tests/scheduling.test.ts`.
- **BullMQ `5.81.6` Monitoring Runtime (`apps/worker/src/monitoring/`):**
  - Two isolated queues: `tracepilot-monitoring-control` (`upsertJobScheduler` for `monitoring-dispatch-scheduler` every `5000ms` and `monitoring-retention-scheduler` every `3600000ms`, concurrency `1`) and `tracepilot-health-checks` (concurrency `4`, minimal payload with zero target URLs/secrets).
  - Pure `pg.Pool` `monitoring.repository.ts` (`claimDueServices` via `FOR UPDATE SKIP LOCKED`, `markServiceDispatched`, `releaseServiceLease`, `persistScheduledCheckAndTransition` with `ON CONFLICT (execution_id) DO NOTHING` + `FOR UPDATE` version guard, bounded `deleteExpiredHealthChecks`).
  - `monitoring.processor.ts` shares the exact Redis lock key format (`tracepilot:monitoring:lock:<serviceId>`) with API manual checks; target failures (`503`, `TIMEOUT`, etc.) complete normally as legitimate observations and are never retried as queue infrastructure errors.
  - Added CLI diagnostics (`apps/worker/src/monitoring/monitoring-status.ts`, `npm run monitoring:status`) checking Redis TTL heartbeats, active Job Schedulers, and queue counts.
- **API Extensions:** Updated `service.service.ts` to maintain `nextCheckAt` and `service_monitoring_windows` atomically across create/update/pause/resume/archive; added `GET /:serviceId/statistics`, `GET /:serviceId/timeseries` (parameterized `date_bin` + `generate_series`, max `360` buckets, `null` for empty buckets), and `GET /:serviceId/latest-check`.
- **Docs Created/Updated:** Added [monitoring-scheduler.md](../architecture/monitoring-scheduler.md), [monitoring-reliability.md](../architecture/monitoring-reliability.md), and [monitoring-statistics.md](../api/monitoring-statistics.md); updated [database-design.md](../database/database-design.md), [local-setup.md](local-setup.md), [demo-service.md](demo-service.md), [tracepilot-monitoring.postman_collection.json](../api/tracepilot-monitoring.postman_collection.json), and [README.md](../../README.md).

### Real Automatic Monitoring Demonstration (`examples/demo-service` `127.0.0.1:4200` + isolated worker + isolated API `127.0.0.1:4199`, `tracepilot_test`)
- Zero manual `/check-now` calls; `checkIntervalSeconds: 15`, `timeoutMs: 1000`, `failureThreshold: 2`, `recoveryThreshold: 2`.
- 3 automatic `SCHEDULED` successes (`19 ms`, `9 ms`, `6 ms`) → **`HEALTHY`** (`2026-12-20T12:25:20.182Z`).
- Switched demo to `unhealthy` (`503`): check #4 (`3 ms`) → **`DEGRADED`** (`12:25:33.545Z`); check #5 (`4 ms`) → **`DOWN`** (`12:25:49.444Z`).
- Restored demo to `healthy` (`200`): check #6 (`7 ms`) + check #7 (`6 ms`) → **`HEALTHY`** (`12:26:21.545Z`).
- Paused 18s: `countBefore: 7`, `countAfter: 7` (**0** checks run while paused).
- Resumed (`configurationVersion` → `3`): check #8 (`5 ms`, `sched-cade0ac6-ddba-4a66-b9c2-2b19fd0f6789-3-1797769599`) → **`HEALTHY`** (`12:26:41.781Z`).
- Worker restarted: check #9 (`17 ms`, `sched-cade0ac6-ddba-4a66-b9c2-2b19fd0f6789-3-1797769615`) → **`HEALTHY`** (`12:26:55.995Z`).
- Verified `duplicateExecutionIds: 0`, `scheduledSuccessPercentage: 77.78`, `averageLatencyMs: 8`, `p50: 6`, `p95: 18`, `p99: 19`, `3/61` non-empty `1m` time-series buckets. *(Note: `totalExpectedChecks: 7` vs `totalCompletedChecks: 9` because `floor(duration / interval)` excludes the immediate `t=0` check on create/resume.)*

### Automated Tests, Build, Lint & Health (Phase 4B — All Passed)
- `npm run db:validate` & `npm run db:status` → **Passed** (`4 migrations found`, `Database schema is up to date!`)
- `npm run format:check` → **Clean** (`All matched files use Prettier code style!`)
- `npm run lint` → **0 errors, 0 warnings**
- `npm run typecheck` → **Passed** (all 6 workspaces)
- `npm run build` → **Passed** (all 6 workspaces; Vite `5.77s`, zero warnings)
- `npm test` (unit) → **66 passed** (`@tracepilot/validation`: 4, `@tracepilot/monitoring`: 23, `@tracepilot/api`: 35, `@tracepilot/worker`: 4)
- `npm run test:scheduler` (real PG + Redis + BullMQ) → **4 passed** (`3.24s`)
- `npm run test:monitoring` (real PG + Redis) → **4 passed** (`11.67s`)
- `npm run test:web` → **36 passed**
- `npm run test:db` → **18 passed**
- `npm run test:auth` → **18 passed**
- `npm run test:email` → **6 passed**
- `npm run test:rbac` → **5 passed**
- `npm run test:workspaces` → **6 passed**
- `npm run test:e2e` (Playwright + Chrome) → **2 passed** (`1.7m`)
- `uv run --directory apps/ai-service ruff check .` → **All checks passed!**
- `uv run --directory apps/ai-service pytest -v` → **4 passed, 1 warning** (`StarletteDeprecationWarning`)
- **Total automated tests passed: `169`**
- `npm run health` → **Exit code `0`** (`RESULT: PASS — All required services are healthy.`, `pgvector v0.8.6`)
- `npm run worker:smoke` → **Exit code `0`** (`smoke-1cd5dce4-aefb-4752-a1a7-7fe862d91d4c`)
- `npm run monitoring:status` → **Exit code `0`** (`status: "HEALTHY"`, `schedulerStatus: "HEALTHY"`, `workerStatus: "HEALTHY"`, `registeredSchedulers: 2`, `issues: []`)

---

## Phase 4A Verification Log (2026-12-20)

### Key Implementation Highlights
- **Reusable Monitoring Package (`packages/monitoring` — `@tracepilot/monitoring`):**
  - `target-policy.ts`: strict canonical URL parser, default-deny exact `(protocol, hostname, port, pathname)` allowlist, unconditional block of metadata/link-local/unspecified/multicast/IPv4-mapped IPv6 addresses, loopback blocked in production or when `MONITORING_ALLOW_LOOPBACK_TARGETS=false`, private/RFC1918/CGNAT/ULA blocked, and `resolveAndAuthorizeTarget()` DNS validation for socket IP pinning.
  - `http-probe.ts`: native Node.js `http`/`https` probe (`GET`/`HEAD` only, `agent: false`, DNS-pinned `lookup` + TLS `servername` + `rejectUnauthorized: true`, zero redirects/cookies/auth/proxies, monotonic `performance.now()` latency, `AbortSignal`, bounded drain discarding body).
  - `health-state.ts`: pure deterministic transition calculator (`UNKNOWN`, `HEALTHY`, `DEGRADED`, `DOWN`, `PAUSED`); `INTERNAL_ERROR` and `TARGET_DISALLOWED` do not increment failure counters or distort summaries.
- **Database Schema & Migration (`20261220120000_add_service_monitoring_foundation`):**
  - Added 6 enums, `MonitoredService` (`monitored_services`), and `HealthCheck` (`health_checks`) with 3- and 4-column compound FKs, `onDelete: Restrict` history preservation (`409 ENVIRONMENT_HAS_SERVICES`), PostgreSQL `CHECK` constraints, and unique `execution_id`.
  - Applied cleanly to both `tracepilot_dev` and `tracepilot_test` (`3 migrations`, `Database schema is up to date!`).
- **RBAC, Audit & Backend Modules:**
  - Added 8 permissions (`ADMIN`: 24, `DEVELOPER`: 16 [no `SERVICE_ARCHIVE`], `VIEWER`: 6 [`SERVICE_READ`, `HEALTH_HISTORY_READ`]) and 6 `SERVICE_*` audit events.
  - Added `apps/api/src/modules/services/` and `apps/api/src/modules/health-checks/` (Redis `NX EX` lock + cooldown + Lua conditional release, HTTP probe strictly outside DB transactions, version-guarded `configurationVersion` state transitions, cursor-paginated history, honest `null` empty summary, manual/scheduled breakout).
  - Added `examples/demo-service/` (loopback-only `127.0.0.1:4200`, `GET`/`HEAD` `/health` & `/readyz`, startup-only modes `healthy`/`unhealthy`/`slow`, zero remote-control endpoints).
- **Fixes Made During Verification:**
  - Fixed `service.service.ts` to import `toKebabSlug` instead of missing `slugify`.
  - Fixed `service.repository.ts` and `health-check.repository.ts` cursor type (`timestamp` instead of `createdAt`) to match `decodeCursor`.
  - Fixed `monitoring.integration.test.ts` JWT helper destructuring (`signed.token`) and concurrent lock test (`Promise.all` instead of lazy Supertest start order).
  - Excluded `tests/monitoring/**` in `apps/api/vitest.config.ts` so `npm test` runs unit tests only while `npm run test:monitoring` runs the real PG/Redis suite.
  - Added `examples/**/*.mjs` Node globals to `eslint.config.mjs` and formatted 10 Phase 4A files with Prettier.
- **Docs Created/Updated:** Added [service-monitoring.md](../architecture/service-monitoring.md), [services.md](../api/services.md), [demo-service.md](demo-service.md), and [tracepilot-monitoring.postman_collection.json](../api/tracepilot-monitoring.postman_collection.json); updated [database-design.md](../database/database-design.md), [api-contracts.md](../api/api-contracts.md), [local-setup.md](local-setup.md), and [README.md](../../README.md).

### Standalone Local Demo Verification (`examples/demo-service` `127.0.0.1:4200` + isolated API `127.0.0.1:4199`, `tracepilot_test`)
- Initial status: `UNKNOWN`
- `healthy-1`: API `200`, target HTTP `200`, `SUCCESS`, `15 ms` → **`HEALTHY`**
- `unhealthy-1`: API `200`, target HTTP `503`, `FAILURE` (`UNEXPECTED_STATUS`), `6 ms` → **`DEGRADED`**
- `unhealthy-2`: API `200`, target HTTP `503`, `FAILURE` (`UNEXPECTED_STATUS`), `6 ms` → **`DOWN`**
- `recovery-1`: API `200`, target HTTP `200`, `SUCCESS`, `5 ms` (`consecutiveSuccesses: 1`) → stays **`DOWN`**
- `recovery-2`: API `200`, target HTTP `200`, `SUCCESS`, `5 ms` (`consecutiveSuccesses: 2`) → **`HEALTHY`**
- `slow-timeout`: API `200`, target HTTP `null`, `FAILURE` (`TIMEOUT`), `1016 ms` → **`DEGRADED`**
- Health summary: `totalEligibleChecks: 6`, `successfulChecks: 3`, `failedChecks: 3`, `averageLatencyMs: 176`, `checkSuccessPercentage: 50`, `hasSufficientData: true`, `manual.totalChecks: 6`, `scheduled.totalChecks: 0` (`scheduled.checkSuccessPercentage: null`).
- Security checks: cross-workspace outsider `GET /checks` returned **`404`**; PostgreSQL `health_checks` row count **`6`**; `healthCheckHasBodyColumn: false`; test rows cleaned up afterward.

### Automated Tests, Build, Lint & Health (Phase 4A — All Passed)
- `npm run db:validate` & `npm run db:status` → **Passed** (`3 migrations found`, `Database schema is up to date!`)
- `npm run format:check` → **Clean** (`All matched files use Prettier code style!`)
- `npm run lint` → **0 errors, 0 warnings**
- `npm run typecheck` → **Passed** (all 6 workspaces)
- `npm run build` → **Passed** (all 6 workspaces; Vite `22.24s`, zero warnings)
- `npm test` (unit) → **60 passed** (`@tracepilot/validation`: 4, `@tracepilot/monitoring`: 17, `@tracepilot/api`: 35, `@tracepilot/worker`: 4)
- `npm run test:web` (Vitest + RTL + jsdom) → **36 passed**
- `npm run test:monitoring` (real PG `tracepilot_test` + Redis) → **4 passed** (`11.83s`)
- `npm run test:db` (real PG `tracepilot_test`) → **18 passed**
- `npm run test:auth` (real PG `tracepilot_test` + Redis) → **18 passed**
- `npm run test:email` (real PG + Redis + Mailpit + restarted worker) → **6 passed**
- `npm run test:rbac` (real PG `tracepilot_test`) → **5 passed**
- `npm run test:workspaces` (real PG `tracepilot_test` + Redis) → **6 passed**
- `npm run test:e2e` (Playwright + local Chrome) → **2 passed** (`1.9m`)
- `uv run --directory apps/ai-service ruff check .` → **All checks passed!**
- `uv run --directory apps/ai-service pytest -v` → **4 passed, 1 warning** (`StarletteDeprecationWarning`)
- **Total automated tests passed: `159`**
- `npm run health` → **Exit code `0`** (`RESULT: PASS — All required services are healthy.`, `pgvector v0.8.6`)
- `npm run worker:smoke` → **Exit code `0`** (`smoke-353b891c-0253-4ac2-bd4b-faa0eb025f00`)

---

## Phase 3C Verification Log (2026-12-20)

### Key Implementation Highlights
- **Zero backend changes:** Reused existing Phase 2E APIs (`workspaces`, `projects`, `environments`, `members`, `audit-logs`), accurate aggregate counts (`projectCount`, `memberCount`, `environmentCount`), cursor pagination, and domain conflict codes (`LAST_ADMIN_PROTECTED`, `LAST_ENVIRONMENT_PROTECTED`, `PROJECT_SLUG_CONFLICT`, `ENVIRONMENT_SLUG_CONFLICT`, `MEMBER_ALREADY_EXISTS`).
- **Phase 3B feedback fixes:** Removed duplicate `"Return to sign in"` link on `/verify-email` success state; replaced technical JWT/HttpOnly copy on `/settings/security` with user-friendly guidance; fixed `pluralize()` formatting (`0 projects`, `1 project`, `2 projects`); tightened `AuthLayout` highlights; hid unfinished navigation items from the sidebar.
- **Context, Permissions & Cache Isolation:** Added [useWorkspaceContext.ts](../../apps/web/src/features/workspaces/hooks/useWorkspaceContext.ts), [context-store.ts](../../apps/web/src/stores/context-store.ts) (user-namespaced IDs only, always revalidated against live server lists), [permissions.ts](../../apps/web/src/lib/permissions/permissions.ts) (16 deny-by-default permissions mirroring backend RBAC), and user+workspace-scoped query keys in [query-client.ts](../../apps/web/src/lib/query/query-client.ts).
- **Functional Pages & Header Switchers:** Replaced placeholder selectors with real `WorkspaceSwitcher`, `ProjectSwitcher`, and `EnvironmentSwitcher` (color-coded `Development` blue, `Staging` amber, `Production` green, `Custom` purple); built `OverviewPage`, `WorkspacesPage`, `WorkspaceDetailPage`, `WorkspaceSettingsPage`, `ProjectsPage`, `ProjectDetailPage` (with `EnvironmentsSection` + `EnvironmentFormDialog`), `MembersPage` (desktop table + mobile card layout), and `AuditLogsPage` (`ADMIN` only, sanitized metadata drawer + copy correlation ID).
- **Docs:** Added [frontend-workspace-management.md](../architecture/frontend-workspace-management.md) with Mermaid diagrams and updated [frontend-architecture.md](../architecture/frontend-architecture.md), [local-setup.md](local-setup.md), and [README.md](../../README.md).

### Production Bundle & Exclusion Check (`npm run build`)
- Built all 5 workspaces cleanly (`vite v6.4.6`, `14.96s`, zero chunk warnings).
- Key chunks: `vendor-react` **`246.47 kB` (`78.43 kB` gzip)**, `index` **`173.49 kB` (`36.45 kB` gzip)**, `vendor-radix` **`119.90 kB` (`29.59 kB` gzip)**, `vendor-zod` **`80.03 kB` (`21.98 kB` gzip)**, `vendor-query` **`41.22 kB` (`12.22 kB` gzip)**, `vendor-router` **`40.56 kB` (`14.65 kB` gzip)**, `MembersPage` **`32.72 kB` (`5.50 kB` gzip)**, `ProjectDetailPage` **`26.92 kB` (`4.94 kB` gzip)**, `OverviewPage` **`24.29 kB` (`3.67 kB` gzip)**, `AuditLogsPage` **`20.62 kB` (`3.63 kB` gzip)**, `WorkspaceDetailPage` **`12.63 kB`**, `ProjectsPage` **`11.74 kB`**, `WorkspaceSettingsPage` **`10.63 kB`**, `WorkspacesPage` **`9.99 kB`**.
- **Exclusion verification:** `JS_COUNT: 39`, `UI_PREVIEW_FILE: false`, `UI_PREVIEW_TEXT_IN_DIST: false`, `REACT_DEV_CODE: false`.

### Real Browser E2E & Visual Verification (`docs/screenshots/phase-3c/`)
- `npm run test:e2e` ran both [auth-lifecycle.spec.ts](../../tests/e2e/auth-lifecycle.spec.ts) and [workspace-lifecycle.spec.ts](../../tests/e2e/workspace-lifecycle.spec.ts) against isolated `4199`/`5199` servers, isolated BullMQ prefix/queue, `tracepilot_test`, and real Mailpit: **2/2 passed (`1.5m`)**.
- Verified multi-user workflow (`ADMIN`, `DEVELOPER`, `VIEWER`): register/verify 3 accounts → create workspace → switch workspace → create `AI Support Desk` & `Identity API` → verify default `Development` env → add `Staging` & `Production` → add members → verify `DEVELOPER` edit & `VIEWER` read-only permissions → promote `VIEWER` to `DEVELOPER` & confirm reload access → remove member & confirm access denied → verify `LAST_ADMIN_PROTECTED` → verify audit logs → logout.
- 17 screenshots saved & inspected: `01-overview-dark.png`, `02-overview-light.png`, `03-workspace-selector.png`, `04-workspace-list.png`, `05-create-workspace.png`, `06-project-list.png`, `07-create-project.png`, `08-project-details.png`, `09-environments.png`, `10-members.png`, `11-change-role.png`, `12-audit-logs.png`, `13-workspace-settings.png`, `14-viewer-interface.png`, `15-mobile-overview.png`, `16-mobile-projects.png`, `17-mobile-members.png`.
- **Visual fixes applied after inspection:** Added stacked mobile card layout (`md:hidden`) in `MembersPage.tsx` eliminating horizontal scrolling of Role badges on `390x844`; waited for the `Production` table cell before capturing `08-project-details.png`.

### Automated Tests, Build, Lint & Health (Phase 3C — All Passed)
- `npm run format:check` → **Clean** (`All matched files use Prettier code style!`)
- `npm run lint` → **0 errors, 0 warnings**
- `npm run typecheck` → **Passed** (all 5 workspaces)
- `npm run build` → **Passed** (all 5 workspaces; Vite `14.96s`, zero warnings)
- `npm run test` (unit) → **43 passed** (`@tracepilot/validation`: 4, `@tracepilot/api`: 35, `@tracepilot/worker`: 4)
- `npm run test:web` (Vitest + RTL + jsdom) → **36 passed** (`auth-refresh`: 6, `permissions-context`: 6, `ui-components`: 4, `system-status`: 3, `app-shell`: 5, `auth-flows`: 5, `workspace-management`: 7)
- `npm run test:e2e` (Playwright + local Chrome) → **2 passed** (`1.5m`: `auth-lifecycle` + `workspace-lifecycle`)
- `npm run test:db` (real PG `tracepilot_test`) → **18 passed**
- `npm run test:auth` (real PG `tracepilot_test` + Redis) → **18 passed** (`sessions`: 9, `auth`: 9)
- `npm run test:email` (real PG + Redis + Mailpit + restarted worker) → **6 passed**
- `npm run test:rbac` (real PG `tracepilot_test`) → **5 passed**
- `npm run test:workspaces` (real PG `tracepilot_test` + Redis) → **6 passed**
- `uv run --directory apps/ai-service ruff check .` → **All checks passed!**
- `uv run --directory apps/ai-service pytest -v` → **4 passed, 1 warning** (`StarletteDeprecationWarning`)
- **Total automated tests passed: `138`**
- `npm run health` → **Exit code `0`** (`RESULT: PASS — All required services are healthy.`)
- `npm run worker:smoke` → **Exit code `0`** (`PASS: smoke-fd24e962-b0ee-452e-80e6-1f1552dbab8d`)

---

## Phase 3B Verification Log (2026-12-20)

### Dependencies Installed (Exact Pinned)
- `apps/web`: `react-hook-form@7.54.2`, `@hookform/resolvers@3.10.0`, `zod@3.25.76` (aligned with root hoisted `zod@3.25.76` to fix a duplicate-Zod `tsc` hang inside `zodResolver`)
- Root devDependencies: `@playwright/test@1.51.1` (reuses local Google Chrome / Edge alongside `playwright-core@1.51.1`; zero browser download)

### Key Implementation Highlights
- **Typography, Contrast & Customer-Facing Polish:** Enlarged centralized tokens (`26px` page, `19px` section, `15.5px` card, `14px` body/nav/input, `13px` secondary), raised dark-mode text contrast (`#F8FAFC` / `#A8B5C8` / `#7F8FA6`), removed internal dev labels and repeated `Soon` sidebar badges, standardized dev hostnames to `http://127.0.0.1:5174` and `http://127.0.0.1:4100`, and guarded `/dev/ui-preview` breadcrumb label behind `import.meta.env.DEV`.
- **In-Memory Token Lifecycle & Cross-Tab Coordination:** Non-persistent Zustand `auth.store` (`accessToken` never touches `localStorage`, `sessionStorage`, `IndexedDB`, or URLs); single-flight `refresh-manager` using Web Locks API (`tracepilot-auth-refresh`), `BroadcastChannel` (`tracepilot-auth-events`, zero tokens broadcast), and `sessionEpoch` logout abort guard; centralized `api/client.ts` (`X-TracePilot-CSRF: 1`, `credentials: 'include'`, single retry on `401` for idempotent `GET`/`HEAD` only, never refreshes on `403` or public auth routes).
- **Pages & Route Guards:** Balanced two-column `AuthLayout` (desktop brand panel + illustrative telemetry SVG + highlights, single-column mobile), `LoginPage`, `RegisterPage`, `CheckEmailPage` (60s resend cooldown + `Retry-After`), `VerifyEmailPage` (`#token=` stripped immediately, `POST`-only confirmation), `ForgotPasswordPage`, `ResetPasswordPage`, `SecuritySettingsPage`, `ProtectedRoute` (`getSafeRedirectPath`), `PublicOnlyRoute`, `VerifiedEmailRoute`, plus real `OverviewPage` (`GET /api/v1/workspaces`) and `AccountMenu`.
- **Docs:** Added [frontend-authentication.md](../architecture/frontend-authentication.md) with Mermaid diagrams and updated [frontend-architecture.md](../architecture/frontend-architecture.md), [local-setup.md](local-setup.md), and [README.md](../../README.md).

### Production Bundle & Exclusion Check (`npm run build`)
- Built all 5 workspaces cleanly (`vite v6.4.6`, `15.58s`, zero chunk warnings, `chunkSizeWarningLimit` untouched).
- Key chunks: `vendor-react` **`246.47 kB` (`78.43 kB` gzip)**, `index` **`131.69 kB` (`29.41 kB` gzip)**, `vendor-radix` **`99.36 kB` (`24.21 kB` gzip)**, `vendor-zod` **`77.30 kB` (`21.11 kB` gzip)**, `vendor-query` **`41.22 kB` (`12.22 kB` gzip)**, `vendor-router` **`40.30 kB` (`14.58 kB` gzip)**, `vendor-icons` **`22.72 kB` (`4.80 kB` gzip)**, `SystemStatusPage` **`16.50 kB`**, `SecuritySettingsPage` **`13.57 kB`**, `OverviewPage` **`9.22 kB`**, `ResetPasswordPage` **`8.46 kB`**, `RegisterPage` **`8.34 kB`**, `VerifyEmailPage` **`8.16 kB`**, `LoginPage` **`7.33 kB`**, `CheckEmailPage` **`6.93 kB`**, `ForgotPasswordPage` **`6.21 kB`**.
- **Exclusion verification:** `JS_COUNT: 27`, `UI_PREVIEW_FILE: false`, `UI_PREVIEW_TEXT_IN_DIST: false`, `REACT_DEV_CODE: false`.

### Real Browser E2E & Screenshots (`docs/screenshots/phase-3b/`)
- Executed via `npm run test:e2e` ([scripts/run-e2e.mjs](../../scripts/run-e2e.mjs) + [tests/e2e/auth-lifecycle.spec.ts](../../tests/e2e/auth-lifecycle.spec.ts)) using local Chrome, isolated ports (`4199`/`5199`), isolated BullMQ prefix/queue (`tp-e2e-*` / `tracepilot-email-e2e-*`), `tracepilot_test`, and real Mailpit: **1/1 passed (`23.6s`)**.
- Verified end-to-end: register → Mailpit email → `#token=` stripped → `POST /verify-email` → login → zero tokens in Web Storage → reload cookie restore → `/settings/security` → simultaneous 2-tab Web Locks refresh → logout + protected-route block → forgot password → Mailpit reset → old password rejected & new password accepted.
- 12 screenshots captured & visually inspected: `01-login-dark.png`, `02-login-light.png`, `03-register-dark.png`, `04-check-email.png`, `05-verify-email-success.png`, `06-forgot-password.png`, `07-reset-password.png`, `08-authenticated-overview.png`, `09-security-sessions.png`, `10-mobile-login.png`, `11-mobile-register.png`, `12-mobile-security.png`.
- **Visual fixes applied after screenshot inspection:** Tightened `AuthLayout.tsx` spacing so the desktop brand footer fits inside `1366x768`; tightened `Sidebar.tsx` vertical spacing so `Security` stays clear of the bottom footer divider on `1366x768` even in dev mode with `UI Preview`; fixed mobile padding on `AccountMenu.tsx` so the `JP` avatar renders symmetrically as a circle at `390x844`.

### Automated Tests, Build, Lint & Health (All Passed)
- `npm run format:check` → **Clean** (`All matched files use Prettier code style!`)
- `npm run lint` → **0 errors, 0 warnings**
- `npm run typecheck` → **Passed** (all 5 workspaces)
- `npm run build` → **Passed** (all 5 workspaces; Vite `15.58s`, zero warnings)
- `npm run test` (unit) → **43 passed** (`@tracepilot/validation`: 4, `@tracepilot/api`: 35, `@tracepilot/worker`: 4)
- `npm run test:web` (Vitest + RTL + jsdom) → **23 passed** (`auth-refresh`: 6, `ui-components`: 4, `system-status`: 3, `app-shell`: 5, `auth-flows`: 5)
- `npm run test:e2e` (Playwright + local Chrome) → **1 passed** (`23.6s`)
- `npm run test:db` (real PG `tracepilot_test`) → **18 passed**
- `npm run test:auth` (real PG `tracepilot_test` + Redis) → **18 passed** (`sessions`: 9, `auth`: 9)
- `npm run test:email` (real PG + Redis + Mailpit + restarted worker) → **6 passed**
- `npm run test:rbac` (real PG `tracepilot_test`) → **5 passed**
- `npm run test:workspaces` (real PG `tracepilot_test` + Redis) → **6 passed**
- `uv run --directory apps/ai-service ruff check .` → **All checks passed!**
- `uv run --directory apps/ai-service pytest -v` → **4 passed, 1 warning** (`StarletteDeprecationWarning`)
- **Total automated tests passed: `124`**
- `npm run health` → **Exit code `0`** (`RESULT: PASS — All required services are healthy.`)
- `npm run worker:smoke` → **Exit code `0`** (`PASS: smoke-87da70a9-1b71-4edd-970e-5d97f3e15464`)

---

## Phase 3A Verification Log (2026-12-20)

### Dependencies Installed (Exact Pinned)
- `apps/web` runtime: `zustand@5.0.3`, `@radix-ui/react-avatar@1.1.3`, `@radix-ui/react-checkbox@1.1.4`, `@radix-ui/react-dialog@1.1.6`, `@radix-ui/react-dropdown-menu@2.1.6`, `@radix-ui/react-label@1.1.2`, `@radix-ui/react-select@2.1.6`, `@radix-ui/react-separator@1.1.2`, `@radix-ui/react-switch@1.1.3`, `@radix-ui/react-tabs@1.1.3`, `@radix-ui/react-tooltip@1.1.8`
- `apps/web` devDependencies: `@testing-library/react@16.2.0`, `@testing-library/jest-dom@6.6.3`, `@testing-library/user-event@14.6.1`, `jsdom@26.0.0`
- Root devDependencies: `playwright-core@1.51.1` (reuses local Google Chrome; zero browser download bloat)
- *(Note: caught and fixed an earlier parallel `npm install` lockfile omission by reinstalling `apps/web` UI packages sequentially so `apps/web/package.json` and `package-lock.json` stay fully consistent.)*

### Production Bundle Optimization (Root Cause Fixed)
- **Root cause:** Root `.env` sets `NODE_ENV=development` for backend servers; because `apps/web/vite.config.ts` had `envDir: repoRoot`, `vite build` previously bundled React's development build (`459.40 kB` `vendor-react`) and leaked `UiPreviewPage` (`39.03 kB`).
- **Fix:** Added explicit `define` (`process.env.NODE_ENV: "production"`, `import.meta.env.DEV: false`, `import.meta.env.PROD: true`) on `command === 'build' && mode === 'production'` plus route-level `React.lazy()` and `manualChunks` (`vendor-react`, `vendor-radix`, `vendor-zod`, `vendor-query`, `vendor-router`, `vendor-icons`). Never raised `chunkSizeWarningLimit`.
- **Before (Phase 2E):** Single chunk `630.12 kB` (`184.75 kB` gzip) with Vite >500 kB warning.
- **After (Phase 3A):** Entry `index` **`104.34 kB` (`23.80 kB` gzip)**, `vendor-react` **`246.47 kB` (`78.43 kB` gzip)**, `vendor-radix` **`99.35 kB` (`24.20 kB` gzip)**, `vendor-zod` **`53.68 kB` (`12.28 kB` gzip)**, `vendor-router` **`38.78 kB` (`14.03 kB` gzip)**, `vendor-query` **`38.47 kB` (`11.59 kB` gzip)**, `vendor-icons` **`19.32 kB` (`4.27 kB` gzip)**, `SystemStatusPage` **`17.81 kB` (`4.20 kB` gzip)**, `OverviewPage` **`7.69 kB` (`1.97 kB` gzip)**, `UpcomingPage` **`2.00 kB` (`0.75 kB` gzip)**, `NotFoundPage` **`1.17 kB` (`0.55 kB` gzip)**, `UiPreviewPage` **`0 kB` (verified excluded: `UI_PREVIEW_FILE: false`, `UI_PREVIEW_TEXT_IN_DIST: false`, `REACT_DEV_CODE: false`)**. Zero Vite warnings.

### Real Browser Visual Verification (`docs/screenshots/phase-3a/`)
- Captured via [scripts/capture-phase3a-screenshots.mjs](../../scripts/capture-phase3a-screenshots.mjs) using local `C:\Program Files\Google\Chrome\Application\chrome.exe`.
- 7 screenshots saved & inspected: `01-desktop-dark-shell.png`, `02-desktop-light-shell.png`, `03-collapsed-sidebar.png`, `04-mobile-nav-drawer.png`, `05-system-status-live.png`, `06-ui-preview-dev.png`, `07-command-palette.png`.
- **Visual fix applied after inspection:** Tightened sidebar vertical rhythm (`h-8`, `space-y-3 py-2.5`) so all 12 nav items + System Status + UI Preview + Collapse fit 100% cleanly on a `1366x768` laptop screen without scrolling.
- **Overflow checks:** `false` across all 7 viewports (`1920x1080`, `1440x900`, `1366x768`, `1024x768`, `768x1024`, `390x844`, `360x740`).
- **Browser console:** `CONSOLE_ERRORS: 0`, `CONSOLE_WARNINGS: 0`.

### Automated Tests, Build, Lint & Health (All Passed)
- `npm run format:check` → **Clean** (`All matched files use Prettier code style!`)
- `npm run lint` → **0 errors, 0 warnings**
- `npm run typecheck` → **Passed** (all 5 workspaces)
- `npm run build` → **Passed** (all 5 workspaces; Vite `5.40s`, zero warnings)
- `npm run test` (unit) → **43 passed** (`@tracepilot/validation`: 4, `@tracepilot/api`: 35, `@tracepilot/worker`: 4)
- `npm run test:web` (Vitest + RTL + jsdom) → **12 passed** (`ui-components`: 4, `system-status`: 3, `app-shell`: 5)
- `npm run test:db` (real PG `tracepilot_test`) → **18 passed**
- `npm run test:auth` (real PG `tracepilot_test` + Redis) → **18 passed**
- `npm run test:email` (real PG + Redis + Mailpit + restarted worker) → **6 passed**
- `npm run test:rbac` (real PG `tracepilot_test`) → **5 passed**
- `npm run test:workspaces` (real PG `tracepilot_test` + Redis) → **6 passed**
- `uv run --directory apps/ai-service ruff check .` → **All checks passed!**
- `uv run --directory apps/ai-service pytest -v` → **4 passed, 1 warning** (`StarletteDeprecationWarning`)
- **Total automated tests passed: `112`**
- `npm run health` → **Exit code `0`** (`RESULT: PASS — All required services are healthy.`)
- `npm run worker:smoke` → **Exit code `0`** (`PASS: smoke-52e0869f-801b-42af-b8c7-35441762f7e1`)

---

## Phase 2E Verification Log (2026-12-20)

### Phase 2D Remaining Verification (Completed)
- **Worker restart recovery test** (`email-flows.integration.test.ts`): Stopped isolated worker #1, registered a user with no enqueue so `email_deliveries` remained `PENDING`, started isolated worker #2 (`EMAIL_OUTBOX_POLL_INTERVAL_MS=1000`), and confirmed outbox sweeper delivered the Mailpit verification email and transitioned `email_deliveries.status` to `SENT` (**PASSED**, `5872ms`).
- **Password reset transaction rollback test** (`email-flows.integration.test.ts`): Simulated `SIMULATED_SESSION_REVOCATION_FAILURE` inside `tx.session.updateMany`; confirmed password hash, reset token (`consumedAt: null`), active session, refresh token, `AUTH_PASSWORD_RESET_COMPLETED` audit, and `PASSWORD_CHANGED` outbox all rolled back cleanly, original access token stayed `200`, and the reset token stayed usable for a subsequent `200` reset (**PASSED**, `989ms`).

### Key Implementation Highlights
- **Zero schema changes:** Reused existing Prisma 7.10.1 models, composite FKs (`environments[projectId, workspaceId] -> projects[id, workspaceId]`), unique constraints, and `archivedAt` soft-archive columns.
- **Authorization (`apps/api/src/authorization/` + `middleware/`):** 16 strongly typed permissions (`ADMIN`: 16, `DEVELOPER`: 9, `VIEWER`: 4), deny-by-default `hasPermission`, live DB membership lookup on every request (`requireWorkspaceAccess` returns `404` for non-member/archived), `requireVerifiedEmail` (`403`), and in-transaction re-checks (`assertWorkspacePermissionInTx`).
- **Concurrency & Isolation:** `members` mutations lock the workspace row (`FOR SHARE`) and all `workspace_members` rows (`ORDER BY id ASC FOR UPDATE`) to serialize concurrent admin removals/demotions. Environment deletion locks project environments (`FOR UPDATE`) and protects the last remaining environment (`409 LAST_ENVIRONMENT_PROTECTED`).
- **Audit Trail:** Read-only `GET /workspaces/:workspaceId/audit-logs` (`ADMIN` only), cursor-paginated, filterable (`action`, `actorUserId`, `resourceType`, `resourceId`, `from`, `to`), workspace-scoped (`workspaceId = :workspaceId`), and defensively strips forbidden metadata keys.

### Automated Test & Build Results (All Passed)
- `npm run format` & `npm run format:check` → **Clean**
- `npm run db:validate` → **Valid**
- `npm run db:status` → **`Database schema is up to date!`** (`2 migrations`)
- `npm run typecheck` → **Passed** (all 5 workspaces)
- `npm run lint` → **0 errors, 0 warnings**
- `npm test` (unit) → **43 passed** (`@tracepilot/validation`: 4, `@tracepilot/api`: 35, `@tracepilot/worker`: 4)
- `npm run test:db` (real PG `tracepilot_test`) → **18 passed**
- `npm run test:auth` (real PG `tracepilot_test` + Redis `6380`) → **18 passed** (`auth`: 9, `sessions`: 9)
- `npm run test:email` (real PG + Redis + Mailpit + restarted worker) → **6 passed**
- `npm run test:rbac` (real PG `tracepilot_test`) → **5 passed**
- `npm run test:workspaces` (real PG `tracepilot_test` + Redis) → **6 passed**
- `npm run build` → **Passed** (all 5 workspaces; Vite built in `15.22s`, non-blocking `630.12 kB` chunk warning)
- `uv run --directory apps/ai-service ruff check .` → **All checks passed!**
- `uv run --directory apps/ai-service pytest -v` → **4 passed, 1 warning** (`StarletteDeprecationWarning`)
- **Total automated tests passed: `100`**

### Live 13-Step Phase 2E API Lifecycle (`tracepilot_test` + `tracepilot:live2e:rl`)
- Registered, verified via Mailpit, and authenticated 4 users (`admin`, `dev`, `viewer`, `outsider`).
- Created workspace (`201`, `ADMIN`) → added `DEVELOPER` & `VIEWER` (`201`/`201`) → created project as `DEVELOPER` (`201`, auto `Development` env, `envCount=1`) → created `Staging` env (`201`) → `VIEWER` read envs (`200`, `2` envs) → `VIEWER` denied `createProject` (`403`) & `auditLogs` (`403`) → `outsider` denied workspace (`404`) & project (`404`) → promoted `viewer` to `DEVELOPER` and immediately created project with same JWT (`200`/`201`) → removed `dev` and immediately blocked subsequent GET (`200`/`404`) → last `ADMIN` delete (`409`) & demote (`409`) blocked → `audit-logs` (`200`, `11` workspace-scoped events).
- Direct PostgreSQL confirmation: `{"admin_count":1,"member_count":2,"project_count":2,"env_count":3}`.
- `npm run health` → **Exit code `0`** (`RESULT: PASS — All required services are healthy.`).
- `npm run worker:smoke` → **Exit code `0`** (`PASS: smoke-83601889-a5a0-4b48-9412-1ab02c5ca22c`).
- Cleanup: Deleted `4` Mailpit messages, `4` temporary Redis keys, all test DB rows, and stopped temp processes.

### Documentation & Tooling
- Created `docs/architecture/authorization-flow.md`, `docs/architecture/workspace-isolation.md`, `docs/api/workspaces.md`, `docs/api/projects.md`, and `docs/api/tracepilot-workspaces.postman_collection.json` (`18` items, `6` vars, JSON valid).
- Updated `docs/api/api-contracts.md`, `docs/development/local-setup.md`, `docs/development/progress.md`, and `README.md`.

---

## Phase 2D Verification Log (2026-12-19)

### Dependencies Installed (Exact Pinned)
- `bullmq@5.73.5` (`apps/api`)
- `nodemailer@10.6.8`, `pg@8.13.3` (`apps/worker`)
- `@types/nodemailer@8.0.2`, `@types/pg@8.11.11` (`apps/worker` devDependencies)
- Docker Mailpit profile: `axllent/mailpit:v1.35.1` (`tracepilot-mailpit`, localhost-only `127.0.0.1:1025`/`8025`, `128M` memory limit, `no-new-privileges:true`, healthy)

### Key Implementation Highlights
- **Shared Queue Contract (`packages/validation/src/email.ts`):** `emailJobPayloadSchema` carries **only** `{ deliveryId, type, correlationId }` — no raw tokens, passwords, or email addresses in Redis/BullMQ.
- **Additive Migration (`20261219172100_add_email_outbox_deliveries`):** Adds `email_delivery_type`, `email_delivery_status`, and `email_deliveries` (with `CHECK (attempts >= 0)` and `CHECK (expires_at > created_at)`). Applied to both `tracepilot_dev` and `tracepilot_test` (`2 migrations found`, `Database schema is up to date!`).
- **Worker Outbox & SMTP (`apps/worker/src/`):** Pure parameterized `pg.Pool` repository (no Express import, no duplicate Prisma Client); generates 32-byte `base64url` raw tokens in-worker only, persists SHA-256 digests, cancels superseded pending requests/tokens, invalidates unsent tokens on failed SMTP attempts, and runs a durable `setInterval` outbox sweeper for `PENDING` rows older than `3s`.
- **HTML & Plain-Text Templates:** Dark charcoal + mint green branding, `escapeHtml` helper, `#token=` fragment URLs built strictly from validated `FRONTEND_URL`.
- **API Endpoints (`apps/api/src/`):** `POST /auth/verify-email`, `POST /auth/resend-verification`, `POST /auth/forgot-password`, `POST /auth/reset-password` (`POST`-only so email scanners cannot consume tokens). Registration atomically inserts a `VERIFY_EMAIL` outbox row. Password reset locks `password_reset_tokens` + `users FOR UPDATE`, revokes all sessions & refresh tokens, updates password hash, clears refresh cookie, and queues a token-free `PASSWORD_CHANGED` notification. `createLoginSession` guards against stale login racing a concurrent reset via conditional `passwordHash` match.
- **Rate Limiting & Redaction:** Redis-backed IP + opaque hashed account limiters (plus `60s` resend cooldown). Pino redacts `body.token`, `body.newPassword`, and `*.newPassword`; worker sanitizes SMTP errors stripping `token=...`.

### Automated Test & Build Results (All Passed)
- `npm run format` → **Clean**
- `npm run db:validate` → **Valid**
- `npm run db:status` → **`Database schema is up to date!`** (`2 migrations`)
- `npm run lint` → **0 errors, 0 warnings**
- `npm run typecheck` → **Passed** (all 5 workspaces)
- `npm test` (unit tests) → **35 passed** (`@tracepilot/validation`: 4, `@tracepilot/api`: 27, `@tracepilot/worker`: 4)
- `npm run test:db` (real PG `tracepilot_test`) → **18 passed**
- `npm run test:auth` (real PG `tracepilot_test` + real Redis `6380`, `fileParallelism: false`) → **18 passed** (`auth.integration.test.ts`: 9, `sessions.integration.test.ts`: 9)
- `npm run test:email` (real PG + Redis + Mailpit + real `createEmailProcessor`, `fileParallelism: false`) → **4 passed** (`4.80s`)
- `npm run build` → **Passed** (all 5 workspaces; Vite built in `13.01s`, non-blocking `630.12 kB` chunk warning)
- `uv run --directory apps/ai-service ruff check .` → **All checks passed!**
- `uv run --directory apps/ai-service pytest -v` → **4 passed, 1 warning** (`StarletteDeprecationWarning`)
- **Total automated tests passed: `79`**

### Live End-to-End Mailpit Lifecycle Verification (`tracepilot_test` + `tracepilot:live2d:rl`)
- `STEP_01_REGISTER`: `HTTP 202` → `STEP_02_MAILPIT_VERIFY`: arrived `"Verify your TracePilot AI email address"` → `STEP_03_VERIFY_TOKEN_FRAGMENT`: extracted from `/verify-email#token=...`, `rawInDeliveries=0`, `rawInAudit=0` → `STEP_04_VERIFY_EMAIL`: `HTTP 200` → `STEP_05_DB_VERIFIED`: `email_verified_at_set=true` → `STEP_06_LOGIN_INITIAL`: `HTTP 200` (`emailVerified=true`, access + cookie) → `STEP_07_FORGOT_PASSWORD`: `HTTP 202` → `STEP_08_MAILPIT_RESET`: arrived `"Reset your TracePilot AI password"` → `STEP_09_RESET_PASSWORD`: `HTTP 200` → `STEP_10_OLD_SESSION_REJECTED`: `me=401`, `refresh=401` → `STEP_11_LOGIN_AFTER_RESET`: `oldPassword=401`, `newPassword=200` → `STEP_12_MAILPIT_CHANGED`: arrived `"Your TracePilot AI password was changed"`.
- `DB_EMAIL_DELIVERIES`: `VERIFY_EMAIL: SENT`, `RESET_PASSWORD: SENT`, `PASSWORD_CHANGED: SENT`.
- `DB_AUDIT_ACTIONS`: `AUTH_REGISTERED`, `AUTH_EMAIL_VERIFICATION_REQUESTED`, `WORKSPACE_CREATED`, `WORKSPACE_MEMBER_ADDED`, `AUTH_EMAIL_VERIFIED`, `AUTH_SESSION_CREATED`, `AUTH_LOGIN_SUCCEEDED`, `AUTH_PASSWORD_RESET_REQUESTED`, `AUTH_PASSWORD_RESET_COMPLETED`, `AUTH_PASSWORD_CHANGED_NOTIFICATION`, `AUTH_LOGIN_FAILED`, `AUTH_SESSION_CREATED`, `AUTH_LOGIN_SUCCEEDED`.
- **Log leak checks:** `LOG_LEAK_INITIAL_PASSWORD: false`, `LOG_LEAK_NEW_PASSWORD: false`, `LOG_LEAK_VERIFY_TOKEN: false`, `LOG_LEAK_RESET_TOKEN: false`, `LOG_LEAK_ACCESS_TOKEN_1: false`, `LOG_LEAK_ACCESS_TOKEN_2: false`, `LOG_LEAK_REFRESH_COOKIE_1: false`.
- **Cleanup:** Deleted `3` Mailpit test messages, `7` temporary `tracepilot:live2d:rl*` Redis keys, and the test user records from `tracepilot_test`; stopped all 4 temp app processes.
- `npm run worker:smoke` → **`PASS`** (`smoke-890ce2ec-d5c2-4f8a-8b6d-9bd42c29bf59`, exit code `0`).
- `npm run health` → **Exit code `0`** (`RESULT: PASS — All required services are healthy.`).

### Documentation & Tooling
- Created `docs/architecture/email-verification-flow.md` and `docs/architecture/password-reset-flow.md`.
- Updated `docs/api/authentication.md`, `docs/api/api-contracts.md`, `docs/api/tracepilot-auth.postman_collection.json`, `docs/development/local-setup.md`, and `README.md`.

---

## Phase 2C Verification Log (2026-12-19)

### Dependencies Installed (Exact Pinned)
- `jose@6.3.1` (`apps/api`)
- `cookie-parser@1.4.7` (`apps/api`)
- `@types/cookie-parser@1.4.10` (`apps/api` devDependencies)

### Key Implementation Highlights
- **Access Tokens (`apps/api/src/lib/jwt.ts`):** HS256 signed via `jose` with dedicated `JWT_ACCESS_SECRET` (>= 32 chars, fails fast if missing/placeholder/reused pepper/reused `DATABASE_URL`). Claims: `sub`, `sid`, `jti`, `iat`, `exp`, `iss`, `aud`, `tokenUse: "access"`.
- **Refresh Tokens & Cookies (`refresh-token.ts`, `auth-cookies.ts`):** 32 random bytes `base64url`, SHA-256 digest only in PostgreSQL, delivered only via `HttpOnly` cookie (`Path=/api/v1/auth`, `SameSite=Lax`, `Secure=true` enforced in production and `SameSite=None`, host-only without `Domain`). `Cache-Control: no-store` on all auth responses.
- **Rotation & Replay Detection (`session.repository.ts`):** PostgreSQL `FOR UPDATE OF rt, s` row locking serializes concurrent refreshes. On replay, revokes entire `family_id` + session, records `AUTH_REFRESH_REUSE_DETECTED`, **returns `{ outcome: 'reused' }` (commits revocation)**, clears cookie, and returns `401`. Unrelated device sessions stay active. Replacement expiry capped at `session.expires_at`.
- **CSRF Protection (`csrf-protection.ts`):** Exact `Origin` allowlist + required `X-TracePilot-CSRF: 1` header on `login`, `refresh`, `logout`, `logout-all`, and `DELETE /sessions/:sessionId`.
- **Auth Middleware (`authenticate.ts`):** Bearer-only JWT verify + live PostgreSQL session & `ACTIVE` user check; rejects URL query tokens; reusable `requireVerifiedEmail` guard ready for future routes.
- **Session Management:** `GET /auth/me`, `GET /auth/sessions` (omits IP/raw UA, includes `isCurrent`), `DELETE /auth/sessions/:sessionId` (user-scoped `404`), `POST /auth/logout` (works with expired access token, idempotent), `POST /auth/logout-all` (user-scoped).

### Automated Test & Build Results (All Passed)
- `npm run format` → **Clean**
- `npm run db:validate` → **Valid**
- `npm run db:status` → **`Database schema is up to date!`**
- `npm run lint` → **0 errors, 0 warnings**
- `npm run typecheck` → **Passed** (all 5 workspaces)
- `npm test` (unit tests) → **34 passed** (`validation`: 4, `api`: 27, `worker`: 3)
- `npm run test:db` (real PG `tracepilot_test`) → **18 passed**
- `npm run test:auth` (real PG `tracepilot_test` + real Redis `6380`, `fileParallelism: false`) → **18 passed** (`sessions.integration.test.ts`: 9, `auth.integration.test.ts`: 9)
- `npm run build` → **Passed** (all 5 workspaces; Vite built in `13.43s`)
- `uv run --directory apps/ai-service ruff check .` → **All checks passed!**
- `uv run --directory apps/ai-service pytest -v` → **4 passed, 1 warning** (`StarletteDeprecationWarning`)
- **Total automated tests passed: `74`**

### Live End-to-End Lifecycle Verification (`tracepilot_test` + `tracepilot:live2c:rl`)
- `REGISTER` (`202`) → `LOGIN` (`200`, `hasAccess=true`, `httpOnly=true`, `noStore=true`, `rawRefreshInJson=false`) → `GET /me` (`200`) → `REFRESH` (`200`, `rotated=true`) → `GET /sessions` (`200`, `isCurrent=true`) → `LOGOUT` (`200`, `clearedCookie=true`) → `GET /me` after logout (`401 UNAUTHORIZED`).
- **Log leak checks:** `LOG_LEAK_PASSWORD: false`, `LOG_LEAK_ACCESS1: false`, `LOG_LEAK_REFRESH1: false`, `LOG_LEAK_REFRESH2: false`.
- Cleaned `4` temporary `tracepilot:live2c:rl*` Redis keys.
- `npm run worker:smoke` → **`PASS`** (`smoke-b3ef42c6-319e-4a63-a6e7-d73a5c95b5ce`, exit code `0`).
- `npm run health` → **Exit code `0`** (`RESULT: PASS — All required services are healthy.`).

### Documentation & Tooling
- Created `docs/architecture/authentication-flow.md` (Mermaid diagrams for login, JWT validation, refresh rotation, reuse detection, logout/sessions).
- Updated `docs/api/authentication.md`, `docs/api/api-contracts.md`, `docs/api/tracepilot-auth.postman_collection.json`, `docs/development/local-setup.md`, and `README.md`.

---

## Remaining Limitations & Non-Blocking Warnings
1. Phase 3B (frontend auth/session forms + in-memory JWT single-flight refresh) and Phase 3C (workspace/project/member/audit UI pages) and Phase 4–6 (monitoring, logs, metrics, incidents, AI/RAG/MCP) are intentionally deferred.
2. Full Playwright E2E test suite (`npm run test:e2e`) is not yet added; real Chrome visual/overflow/console verification runs via `scripts/capture-phase3a-screenshots.mjs`.
3. `06-ui-preview-dev.png` captures the upper viewport of `/dev/ui-preview` because `AppLayout` uses a fixed `h-screen` shell with an independently scrollable `<main>`.
4. GitHub Actions CI (`.github/workflows/ci.yml`) has not executed remotely yet.
5. Minor pre-existing warnings: Pytest `StarletteDeprecationWarning` and transitive `node-abort-controller@3.1.1`.
6. Note: `vitest.db.config.ts`, `vitest.auth.config.ts`, `vitest.email.config.ts`, `vitest.rbac.config.ts`, and `vitest.workspaces.config.ts` use `fileParallelism: false` and must run sequentially against `tracepilot_test`.
