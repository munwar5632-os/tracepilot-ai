# Database Design

TracePilot AI uses **PostgreSQL 16.15** with the **`pgvector` 0.8.6** extension, managed via **Prisma ORM 7.10.1** (`prisma-client` ESM generator + `@prisma/adapter-pg` driver adapter).

> **Implementation Status:** The **Phase 2A** identity, workspace, session/token, and audit foundation schema (`20261219162200_init_auth_workspace_foundation`), **Phase 2D** email delivery outbox (`email_deliveries`), **Phase 4A** service monitoring foundation (`20261220120000_add_service_monitoring_foundation`: `monitored_services` and `health_checks`), and **Phase 4B** continuous scheduling & monitoring windows (`20261220140000_add_service_scheduling_and_windows`: `next_check_at`, `last_scheduled_at`, `last_scheduled_check_at`, `scheduling_lease_until`, and `service_monitoring_windows`) are **implemented and migrated**. Logs, metrics, incident, RAG, and AI tables remain planned design specifications for future phases.

---

## 1. Connection Management & Lifecycle (`apps/api`)

- **ORM & Config:** `apps/api/prisma.config.ts` holds schema/migrations/seed paths and reads `DATABASE_URL` from root `.env`. `apps/api/prisma/schema.prisma` uses `provider = "prisma-client"` (output: `apps/api/src/generated/prisma`, gitignored).
- **Single Shared Pool (Zero Duplicates):** `apps/api/src/config/database.ts` creates **one** `pg.Pool` (`max`, `idleTimeoutMillis`, `connectionTimeoutMillis`, `statement_timeout`) and shares it between:
  1. `PrismaClient` via `new PrismaPg(pool)` (`apps/api/src/lib/prisma.ts`)
  2. Raw readiness probes (`SELECT 1` and `pg_extension` `vector` check)
- **Per-Request Discipline:** No `PrismaClient` or `pg.Pool` is ever created per HTTP request.
- **Secret-Safe Logging:** Prisma query parameter logging is disabled (`['warn', 'error']` in development, `['error']` in production).
- **Graceful Shutdown:** `database.close()` calls `await prisma.$disconnect()` followed by `await pool.end()`.

---

## 2. Implemented Schema — Phase 2A (Identity, Workspaces & Audit)

### 2.1 Mermaid ER Diagram (Implemented)

```mermaid
erDiagram
    User ||--o{ Workspace : creates
    User ||--o{ WorkspaceMember : joins
    User ||--o{ Project : creates
    User ||--o{ Session : owns
    User ||--o{ EmailVerificationToken : verifies_with
    User ||--o{ PasswordResetToken : resets_with
    User ||--o{ AuditLog : performs

    Workspace ||--o{ WorkspaceMember : has
    Workspace ||--o{ Project : contains
    Workspace ||--o{ Environment : scopes
    Workspace ||--o{ AuditLog : records

    Project ||--o{ Environment : defines

    Session ||--o{ RefreshToken : issues
    RefreshToken ||--o| RefreshToken : replaced_by
```

### 2.2 Implemented Tables (10 Models + `_prisma_migrations`)

| Table | Primary Key | Enums / Special Types | Responsibility |
| --- | --- | --- | --- |
| `users` | `id` (UUID) | `account_status` (`ACTIVE`, `SUSPENDED`, `DEACTIVATED`) | User identity, `email`, `email_normalized`, `password_hash`, verification & login timestamps |
| `workspaces` | `id` (UUID) | `is_demo` (`BOOLEAN`) | Top-level tenant boundary (`slug` unique, optional `archived_at`, creator `SET NULL`) |
| `workspace_members` | `id` (UUID) | `workspace_role` (`ADMIN`, `DEVELOPER`, `VIEWER`) | Multi-workspace membership with per-workspace role |
| `projects` | `id` (UUID) | `is_demo` (`BOOLEAN`) | Workspace-scoped application group (`(workspace_id, slug)` unique) |
| `environments` | `id` (UUID) | `environment_type` (`DEVELOPMENT`, `STAGING`, `PRODUCTION`, `CUSTOM`) | Project environment bound to workspace via composite FK `(project_id, workspace_id)` |
| `sessions` | `id` (UUID) | `ip_address` (`VARCHAR(45)`) | User login sessions with activity, expiry, and revocation metadata |
| `refresh_tokens` | `id` (UUID) | `token_hash` (`CHAR(64)`), `family_id` (UUID) | Hashed opaque refresh tokens supporting rotation chains (`replaced_by_token_id`) and family replay revocation |
| `email_verification_tokens` | `id` (UUID) | `token_hash` (`CHAR(64)`) | Single-use hashed email verification tokens |
| `password_reset_tokens` | `id` (UUID) | `token_hash` (`CHAR(64)`) | Single-use hashed password reset tokens |
| `audit_logs` | `id` (UUID) | `metadata` (`JSONB`) | Historical security/operational events preserved with `ON DELETE SET NULL` |

### 2.3 Key Constraints & Indexes

| Table | Constraint / Index | Purpose |
| --- | --- | --- |
| `users` | `UNIQUE(email_normalized)` + functional `UNIQUE (lower(btrim(email)))` + `CHECK (email_normalized = lower(btrim(email)))` | Prevents case-based duplicate emails even via raw SQL |
| `users` | `INDEX(status)` | Filter active/suspended accounts |
| `workspaces` | `UNIQUE(slug)`, `CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')` | Clean URL-safe unique workspace slugs |
| `workspace_members` | `UNIQUE(workspace_id, user_id)`, `INDEX(user_id, workspace_id)` | One role per user per workspace; fast membership lookup |
| `projects` | `UNIQUE(workspace_id, slug)`, `UNIQUE(id, workspace_id)`, `INDEX(workspace_id, archived_at)` | Workspace-scoped slug uniqueness & target for composite tenant FKs |
| `environments` | `FK (project_id, workspace_id) -> projects(id, workspace_id)`, `UNIQUE(project_id, slug)`, `UNIQUE(id, workspace_id)` | Database-enforced prevention of cross-workspace environment attachment |
| `sessions` | `INDEX(user_id, revoked_at, expires_at)`, `INDEX(expires_at)`, `CHECK (expires_at > created_at)` | Fast active-session queries & expired-session cleanup |
| `refresh_tokens` | `UNIQUE(token_hash)`, `UNIQUE(replaced_by_token_id)`, `INDEX(session_id, revoked_at)`, `INDEX(family_id)`, `INDEX(expires_at)`, `CHECK (replaced_by_token_id IS NULL OR replaced_by_token_id <> id)` | Atomic rotation, replay detection, no self-replacement |
| `email_verification_tokens` | `UNIQUE(token_hash)`, `INDEX(user_id, consumed_at)`, `INDEX(expires_at)`, `CHECK (expires_at > created_at)` | Token lookup & cleanup |
| `password_reset_tokens` | `UNIQUE(token_hash)`, `INDEX(user_id, consumed_at)`, `INDEX(expires_at)`, `CHECK (expires_at > created_at)` | Token lookup & cleanup |
| `audit_logs` | `FK workspace_id -> SET NULL`, `FK actor_user_id -> SET NULL`, `INDEX(workspace_id, created_at DESC)`, `INDEX(actor_user_id, created_at DESC)`, `INDEX(resource_type, resource_id)`, `INDEX(created_at DESC)` | Audit history survives workspace/user deletion; fast chronological filtering |

---

## 3. Tenant Isolation & Append-Only Audit Strategy

| Guarantee | Enforced By |
| --- | --- |
| Case-insensitive email uniqueness | **Database** (`users_email_normalized_key` + `users_email_lower_key` + `CHECK`) |
| Workspace-scoped project slug uniqueness | **Database** (`projects_workspace_id_slug_key`) |
| Environment cannot reference another workspace's project | **Database** (composite FK `(project_id, workspace_id)`) |
| Audit rows preserved when workspace/user deleted | **Database** (`ON DELETE SET NULL`) |
| Authenticated user can only read/write workspaces they belong to | **Application** (RBAC middleware + repository `where: { workspaceId }`, Phase 2B) |
| Append-only `audit_logs` (no `UPDATE`/`DELETE` by API) | **Phase 2B+:** Repository exposes `create`/`findMany` only, plus optional restricted DB role (`REVOKE UPDATE, DELETE ON audit_logs`) and retention-only privileged cleanup job |

---

## 4. Migration & Development Seed Workflow (Windows PowerShell)

```powershell
# Validate schema & generate Prisma 7 client
npm run db:validate
npm run db:generate

# Check migration status & deploy version-controlled migrations
npm run db:status
npm run db:deploy

# Author a new migration during future phases
npm run db:migrate

# Seed idempotent demo data (dev only; blocked when NODE_ENV=production)
npm run db:seed

# Run real PostgreSQL integration tests (isolated tracepilot_test DB)
npm run test:db

# Local-only Prisma Studio (127.0.0.1:5555)
npm run db:studio
```

- Initial migration `20261219162200_init_auth_workspace_foundation` enables `CREATE EXTENSION IF NOT EXISTS vector;` and applies cleanly to both `tracepilot_dev` and a brand-new `tracepilot_test` database.
- `apps/api/prisma/seed.ts` uses non-login-capable credential markers (`!disabled-demo-account:<random-hex>`), RFC-2606 `@tracepilot.example.invalid` identities, and `isDemo: true` flags.

### Transaction Example (Atomic Rotation / Creation)

```ts
await prisma.$transaction(async (tx) => {
  const user = await tx.user.create({ data: { fullName, email, emailNormalized, passwordHash } });
  const workspace = await tx.workspace.create({
    data: { name, slug, createdById: user.id },
  });
  await tx.workspaceMember.create({
    data: { workspaceId: workspace.id, userId: user.id, role: 'ADMIN' },
  });
});
```

---

## 5. Implemented Schema — Phase 4A (Service Monitoring Foundation)

Added via additive migration `20261220120000_add_service_monitoring_foundation`:

| Table | Primary Key | Key Enums / Columns | Purpose |
| --- | --- | --- | --- |
| `monitored_services` | `id` (UUID) | `service_type` (`HTTP_API`, `WEB_APPLICATION`, `HEALTH_ENDPOINT`), `http_method` (`GET`, `HEAD`), `current_status` (`UNKNOWN`, `HEALTHY`, `DEGRADED`, `DOWN`, `PAUSED`), `configuration_version` | Registered authorized HTTP/HTTPS services with environment-scoped unique slug, thresholds, consecutive counters, and soft-archive |
| `health_checks` | `id` (UUID) | `trigger_type` (`MANUAL`, `SCHEDULED`), `outcome` (`SUCCESS`, `FAILURE`), `failure_category`, `execution_id` (unique) | Immutable append-only probe execution history (no raw HTTP response bodies stored) |

- **Compound Foreign Keys:** `monitored_services` references `environments(id, project_id, workspace_id)` with `ON DELETE RESTRICT`; `health_checks` references `monitored_services(id, environment_id, project_id, workspace_id)` with `ON DELETE RESTRICT`.
- **PostgreSQL `CHECK` Constraints:** `expected_status_code` (`100..599`), `check_interval_seconds` (`15..3600`), `timeout_ms` (`1000..10000` and `< check_interval_seconds * 1000`), `failure_threshold`/`recovery_threshold` (`1..10`), `configuration_version >= 1`, non-negative counters/latency, `completed_at >= started_at`.
- **History Preservation:** Archiving a service sets `archived_at` and preserves all `health_checks` rows. Environments with dependent services or checks cannot be deleted (`409 ENVIRONMENT_HAS_SERVICES`).

### Phase 4B Scheduling & Window Extensions (`20261220140000_add_service_scheduling_and_windows`)
- Added `next_check_at`, `last_scheduled_at`, `last_scheduled_check_at`, and `scheduling_lease_until` to `monitored_services` with index `monitored_services_due_schedule_idx (is_enabled, archived_at, next_check_at)`.
- Added `health_checks_service_id_trigger_started_at_idx` and `health_checks_started_at_idx` for scheduled statistics and bounded retention cleanup.
- Added `service_monitoring_windows` (4-column composite FK to `monitored_services` with `ON DELETE RESTRICT`) to record interval changes and pause/resume gaps accurately for coverage and expected-check calculations.

---

## 6. Planned Entities (Future Phases)

*(Design reference only — not yet migrated)*

- **Future Monitoring Additions:** `service_api_keys`, `service_dependencies`
- **Logs & Metrics:** `log_entries` (`TSVECTOR` + `GIN`), `metric_points`
- **Incidents & Notifications:** `incident_rules`, `incidents` (partial unique active fingerprint index), `incident_timeline_events`, `notifications`, `notification_preferences`
- **AI & RAG:** `knowledge_documents`, `document_chunks` (`vector(384)` + `HNSW`), `investigation_runs`, `investigation_messages`, `agent_tool_executions`, `evidence_references`
