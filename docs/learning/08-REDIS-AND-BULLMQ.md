# 08 — Redis & BullMQ Background Workers

## What It Is

**Redis** is an in-memory key-value store and message broker. **BullMQ** sits on top of Redis to provide durable job queues with retries, exponential backoff, concurrency limits, and dead-letter visibility.

*(Documented in `docs/decisions/0003-redis-and-bullmq-background-workers.md`.)*

---

## Why TracePilot Needs Both Redis and BullMQ

In TracePilot AI, Redis plays **three distinct roles** (all fitting inside a `192M` Docker memory limit with `maxmemory 128mb` and `noeviction`):
1. **BullMQ job queues** — Email delivery, scheduled health checks, and smoke jobs.
2. **Pub/Sub fan-out** — Pushing live logs, metrics, health updates, incidents, and notifications from `apps/worker` or `apps/api` to connected Socket.IO clients.
3. **Auth rate-limiting counters** — Shared sliding/fixed-window limits across requests.

---

## Actual Code Excerpt: Bounded Retries & Durable Outbox Sweeper

From [apps/worker/src/index.ts](file:///D:/TracePilot%20AI/apps/worker/src/index.ts#L52-L61):

```ts
  const emailQueue = new Queue<EmailJobPayload>(env.EMAIL_QUEUE_NAME, {
    connection: emailQueueConn,
    prefix: env.BULLMQ_PREFIX,
    defaultJobOptions: {
      attempts: env.EMAIL_JOB_ATTEMPTS,
      backoff: { type: 'exponential', delay: env.EMAIL_RETRY_DELAY_MS },
      removeOnComplete: { age: 3600, count: 200 },
      removeOnFail: { age: 86400, count: 200 },
    },
  });
```

And the **outbox sweeper** right below in [apps/worker/src/index.ts](file:///D:/TracePilot%20AI/apps/worker/src/index.ts#L121-L150):

```ts
  // Durable outbox sweeper: recovers any PENDING email deliveries created during a Redis outage.
  let sweepInFlight = false;
  const sweepOutbox = async (): Promise<void> => {
    if (sweepInFlight) return;
    sweepInFlight = true;
    try {
      const pending = await outboxRepository.findPendingDeliveries(25, 3);
      for (const item of pending) {
        const jobId = `email-${item.id}`;
        const existing = await emailQueue.getJob(jobId);
        if (!existing) {
          await emailQueue.add(
            item.type,
            {
              deliveryId: item.id,
              type: item.type,
              correlationId: item.correlationId,
            },
            { jobId },
          );
```

**Explanation:**
- **`removeOnComplete`/`removeOnFail`** keeps Redis memory bounded (vital with `maxmemory 128mb`).
- **`jobId = email-${item.id}`** guarantees **idempotency**: even if the sweeper runs twice, BullMQ will not enqueue duplicate emails for the same delivery row.
- **`sweepInFlight`** prevents overlapping sweeps inside one worker process.

---

## Why `noeviction` Matters for BullMQ

In [docker-compose.yml](file:///D:/TracePilot%20AI/infrastructure/docker/docker-compose.yml#L36), Redis runs with `--maxmemory 128mb --maxmemory-policy noeviction`. If Redis used `allkeys-lru`, it could silently delete queued job metadata under memory pressure!

---

## What Happens When Redis Goes Down?

- Email deliveries stay safely recorded as `PENDING` inside PostgreSQL `email_deliveries`.
- When Redis returns, the outbox sweeper re-enqueues them automatically and Mailpit receives them cleanly.
- Live Socket.IO streaming temporarily pauses, while REST polling and PostgreSQL monitoring continue uninterrupted.

---

## Common Mistakes

1. **Passing sensitive data directly in BullMQ job payloads:** TracePilot passes only `deliveryId`, `type`, and `correlationId`, fetching details from PostgreSQL inside the worker.
2. **Leaving `removeOnComplete: false`:** Slowly fills Redis RAM until writes fail.
3. **Forgetting graceful shutdown on `SIGINT`/`SIGTERM`:** Kills jobs mid-flight and leaves stalled locks.

---

## Practical Exercises

1. Inspect `apps/worker/src/processors/email.processor.ts` and trace how Mailpit receives a verification email.
2. Stop `tracepilot-redis` for 5 seconds while checking `http://127.0.0.1:4100/readyz` — observe Redis flip to degraded. Restart it with `docker start tracepilot-redis`.
3. Look at `scripts/run-e2e.mjs` to see why E2E runs isolate Redis keys using unique `BULLMQ_PREFIX` values.

---

## Interview Questions & Answers

- **Beginner:** *What is exponential backoff?*  
  **Answer:** Increasing wait delays between retries (e.g., 1s, 2s, 4s) so a temporarily struggling dependency isn't hammered by instant retries.
- **Intermediate:** *What is the transactional outbox pattern?*  
  **Answer:** Write the domain state AND an outbox row (`email_deliveries` / `PENDING`) in the same PostgreSQL transaction, then let a worker enqueue and deliver it reliably—eliminating lost events when Redis is briefly unavailable.
- **Advanced:** *Why must BullMQ use Redis `noeviction` instead of an LRU cache policy?*  
  **Answer:** BullMQ stores locks, streams, and job state as Redis keys; evicting any of them silently loses jobs or corrupts queue invariants.
