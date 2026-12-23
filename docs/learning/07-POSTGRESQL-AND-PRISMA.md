# 07 — PostgreSQL, Prisma & Transactions

## What It Is

TracePilot AI uses **PostgreSQL 16** with the **`pgvector`** extension (`v0.8.6`) for relational data, JSONB telemetry metadata, full-text search, and 384-dimensional vector embeddings—accessed via **Prisma ORM** (plus parameterized `pg.Pool` SQL where raw `pgvector` or atomic claim logic is cleaner).

*(Documented in `docs/decisions/0002-postgresql-with-pgvector.md`.)*

---

## Why PostgreSQL + `pgvector` Instead of a Separate Vector DB?

Running Qdrant/Weaviate/Milvus alongside Postgres consumes extra gigabytes of RAM on a 16 GB laptop and creates **dual-write consistency problems** (what if a document version commits in Postgres while vector deletion fails?). With `pgvector`, chunks, versions, foreign keys, and tenant `workspace_id` filters live inside **one ACID transaction**.

---

## Migration History (Additive Only)

TracePilot uses **11 additive Prisma migrations** under `apps/api/prisma/migrations/`. Never edit an already-applied migration or run `prisma migrate reset` on a DB holding user records. Always verify status with:

```powershell
npm run db:status
```

Key table groups:
- **Identity & Multi-tenancy:** `users`, `sessions`, `workspaces`, `workspace_members`, `projects`, `environments`, `audit_logs`
- **Monitoring & Telemetry:** `services`, `health_checks`, `ingestion_credentials`, `log_entries`, `metric_intervals`
- **Incidents & Notifications:** `incident_rules`, `incidents`, `incident_timeline_events`, `notifications`, `notification_preferences`, `email_deliveries`
- **Knowledge & AI:** `knowledge_documents`, `knowledge_document_versions`, `knowledge_chunks` (`vector(384)`), `investigations`, `assistant_conversations`, `assistant_messages`, `mcp_tool_audit_logs`

---

## Actual Code Excerpt: Transactional Outbox & Optimistic Concurrency

From [apps/worker/src/monitoring/incident-evaluator.ts](file:///D:/TracePilot%20AI/apps/worker/src/monitoring/incident-evaluator.ts#L804-L815):

```ts
            const upd = await pool.query<{ id: string }>(
              `UPDATE incidents
               SET status = 'RESOLVED', resolved_at = NOW(), updated_at = NOW(), version = version + 1,
                   resolution_summary = $2
               WHERE id = $1 AND status <> 'RESOLVED'
               RETURNING id`,
              [
                active.id,
                `Auto-resolved after ${rule.consecutiveRecoveryWindows} healthy window(s).`,
              ],
            );
            if (upd.rows[0]) {
```

**Explanation:** Notice two rock-solid patterns in those 10 lines:
1. **`WHERE id = $1 AND status <> 'RESOLVED' RETURNING id`** prevents duplicate timeline events and duplicate resolution notifications if two worker ticks overlap!
2. **`version = version + 1`** gives optimistic concurrency control across concurrent updates without holding slow row locks.

And in [knowledge.service.ts](file:///D:/TracePilot%20AI/apps/api/src/modules/knowledge/knowledge.service.ts#L392-L416), stale index recovery runs inside `prisma.$transaction(async (tx) => { ... })` so updating the document status, version status, and immutable audit record all succeed or roll back together.

---

## Connection Pooling for 16 GB RAM

- Express API (`pg.Pool` / Prisma) and Worker (`max: 5`, `connectionTimeoutMillis: 5000`, `statement_timeout: 5000` in [apps/worker/src/index.ts](file:///D:/TracePilot%20AI/apps/worker/src/index.ts#L26-L31)) cap open connections and prevent runaway queries from freezing PostgreSQL.

---

## What Happens When PostgreSQL Fails or Restarts?

- Writes throw explicit errors; `/readyz` marks `postgresql: down`.
- Docker mounts a named volume (`tracepilot_pgdata`), so restarts preserve all records, embeddings, and investigation history.

---

## Common Mistakes

1. **Building SQL via string interpolation:** Always use parameterized placeholders (`$1`, `$2`) or Prisma query builders.
2. **Forgetting foreign-key and time-range indexes:** Log and metric queries slow to full table scans quickly without `(workspace_id, service_id, timestamp)` indexes.
3. **Splitting state transition and audit/outbox writes across non-transactional queries:** Leaves orphaned rows if the process crashes midway.

---

## Practical Exercises

1. Run `npm run db:status` and confirm all 11 migrations are up to date.
2. Inspect `infrastructure/docker/postgres/init/01-init-pgvector.sql` to see how `pgvector` is initialized.
3. Find one `prisma.$transaction` call in `apps/api/src/modules/` and explain what invariant it protects.

---

## Interview Questions & Answers

- **Beginner:** *What does ACID stand for, and why does it matter for incident resolution?*  
  **Answer:** Atomicity, Consistency, Isolation, Durability. Updating an incident status, appending its timeline event, and inserting the notification must happen atomically—never half-done.
- **Intermediate:** *What is optimistic concurrency control (`version = version + 1`)?*  
  **Answer:** Instead of locking rows across user think time, updates check the expected version/status in `WHERE`; if another process already changed it, `0` rows update and the caller knows a conflict occurred.
- **Advanced:** *When would you outgrow `pgvector` inside PostgreSQL and consider a dedicated vector store?*  
  **Answer:** When embedding count reaches tens of millions of vectors requiring sharded horizontal scaling, dedicated GPU-accelerated ANN indexing, or isolated query compute so heavy vector scans don't compete with OLTP transactions.
