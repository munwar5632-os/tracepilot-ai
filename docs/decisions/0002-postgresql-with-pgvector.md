# ADR-0002: Unified PostgreSQL + pgvector Datastore

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
TracePilot AI stores relational entities (users, projects, services, incidents, audit logs), time-stamped logs and metrics, and 384-dimensional vector embeddings for RAG troubleshooting runbooks. On a 16 GB RAM laptop, running separate PostgreSQL, Elasticsearch/Loki, InfluxDB, and Qdrant/Chroma containers would quickly exhaust system memory.

## Decision
Use a **single PostgreSQL 16+ instance with the `pgvector` extension** (`pgvector/pgvector:pg16`):
- Relational tables via **Prisma ORM** with strict foreign keys and transactions.
- Full-text log search via PostgreSQL generated `TSVECTOR` + `GIN` index.
- RAG semantic retrieval via `pgvector` `vector(384)` column + `HNSW` cosine index.
- Bounded data retention cleanup via scheduled BullMQ batch deletion jobs.

## Alternatives Considered
- **PostgreSQL + Qdrant/Chroma + Loki:** Rejected for local dev. Too heavy on RAM and adds operational failure modes.
- **SQLite + Chroma:** Rejected. Weak concurrency for worker + API writes and does not mirror production-grade relational observability stacks.

## Consequences / Trade-offs
- **Pros:** One backup, one container, ACID consistency between documents/projects/chunks, straightforward project-scoped vector filtering, low memory footprint (~300–500 MB).
- **Cons:** Less specialized than ClickHouse/Loki/TimescaleDB at extreme ingestion scale (millions of logs/sec). Mitigation: clean repository boundaries allow swapping telemetry storage or adding TimescaleDB partitioning later.
