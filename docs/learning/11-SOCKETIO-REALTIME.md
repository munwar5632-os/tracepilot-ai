# 11 — Socket.IO Realtime Updates

## What It Is

**Socket.IO** provides bidirectional WebSocket communication (with graceful HTTP long-polling fallback) between connected browser tabs and `apps/api`, backed by **Redis Pub/Sub** so events published by `apps/worker` reach browsers immediately.

---

## Why Redis Pub/Sub Bridges Worker and API

`apps/worker` runs in a **separate OS process** from `apps/api`. The worker has no Socket.IO client connections directly—so when it records a health failure, opens/resolves an incident, or emits a notification, it publishes a JSON event to a Redis channel. `apps/api` subscribes and emits strictly to **authorized Socket.IO rooms**.

---

## Room Scoping & Security

Every socket must authenticate with a valid JWT during handshake, then explicitly request room subscription (`logs:subscribe`, `metrics:subscribe`, `incidents:subscribe`, `notifications:subscribe`). Before calling `socket.join(room)`, `apps/api`:
1. Verifies the user still holds membership and the required permission in that workspace/project/environment.
2. Disconnects or removes subscriptions if permissions are revoked (tested explicitly in `tests/logs/logs.integration.test.ts` and `tests/metrics/metrics.integration.test.ts`!).

---

## Realtime Event Flow

```mermaid
flowchart LR
  W["apps/worker (health / incident / email)"] -->|PUBLISH JSON| R["Redis Pub/Sub Channels"]
  A["apps/api (ingest logs / metrics / notifications)"] -->|PUBLISH JSON| R
  R -->|SUBSCRIBE| GW["API Socket.IO Gateway"]
  GW -->|Verified room emit| B1["Authorized Browser Tab (ws1)"]
  GW -.->|NEVER emitted| B2["Unauthorized Browser Tab (ws2)"]
```

---

## Frontend Handling (`useRealtimeConnection`)

The web app listens via a shared Socket.IO hook (`apps/web/src/features/monitoring/` / `useRealtimeConnection`) that:
- Connects only when authenticated.
- Invalidates or updates TanStack Query caches on incoming events (e.g., incrementing header notification bell unread count, appending live log rows).
- Respects pause/resume filters on the Live Logs page so engineers can read a stack trace without rows scrolling away.

---

## What Happens When Socket.IO Disconnects?

- Core monitoring and persistence are unaffected.
- Socket.IO reconnects automatically with backoff; TanStack Query refetches fresh state on focus/reconnect so no missed event stays permanently stale.

---

## Common Mistakes

1. **Broadcasting events globally with `io.emit(...)`:** Leaks cross-tenant logs and incidents to every logged-in user! Always emit to tenant-scoped rooms.
2. **Authenticating only at connect time without re-checking on subscribe/revocation.**
3. **Opening a new Socket.IO connection inside every component** instead of sharing one singleton connection.

---

## Practical Exercises

1. Inspect `packages/monitoring/src/realtime.types.ts` to view the typed realtime event contracts shared across API, worker, and frontend.
2. Open Chrome DevTools → Network → WS while triggering `log-producer.mjs normal` and inspect the live frame arriving.
3. Read the Socket.IO isolation test in `apps/api/tests/metrics/metrics.integration.test.ts`.

---

## Interview Questions & Answers

- **Beginner:** *How does WebSocket differ from normal HTTP polling?*  
  **Answer:** HTTP polling sends repeated requests asking "anything new?". WebSockets hold one persistent connection open so the server pushes events immediately with much lower overhead.
- **Intermediate:** *Why do you need Redis Pub/Sub even with only one API server?*  
  **Answer:** Because `apps/worker` is a separate process that generates health-check and incident events; Redis Pub/Sub cleanly decouples the worker from Socket.IO and also lets you scale to multiple API instances later.
- **Advanced:** *How do you prevent cross-workspace data leaks over WebSockets?*  
  **Answer:** Authenticate handshakes with short-lived JWTs, verify workspace membership and RBAC on every `*:subscribe` event, name rooms with full tenant scope (`ws:<id>:proj:<id>:env:<id>`), and evict sockets when access is revoked.
