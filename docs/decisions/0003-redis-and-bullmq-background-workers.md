# ADR-0003: Redis and BullMQ for Background Jobs & Real-Time Events

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
Health monitoring probes, incident threshold evaluation, email notifications, document embedding triggers, and retention cleanups cannot safely run inside Express HTTP request handlers or fragile `setInterval` timers inside the API process.

## Decision
Run **Redis 7 (Alpine)** paired with **BullMQ** executed by a dedicated `apps/worker` process:
- Repeatable health probe jobs with deterministic `jobId` buckets for idempotency.
- Bounded exponential backoff retries, timeouts, and dead-letter visibility.
- Redis Pub/Sub bridges worker events (new incidents, health changes, recovery) back to `apps/api` Socket.IO rooms.
- Redis also backs distributed rate-limiting counters.

## Alternatives Considered
- **In-process `node-cron` / `setInterval` inside `apps/api`:** Rejected. Blocks event loop, breaks under horizontal scaling, and loses retry/observability guarantees.
- **RabbitMQ / Kafka:** Rejected. Over-engineered and memory-heavy for local single-workstation development.

## Consequences / Trade-offs
- **Pros:** Reliable, inspectable, idempotent async processing, graceful shutdown support, tiny container footprint (`redis:7-alpine` ~30–60 MB RAM).
- **Cons:** Requires Redis as a core runtime dependency.
