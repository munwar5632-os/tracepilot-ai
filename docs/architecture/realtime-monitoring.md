# Real-Time Monitoring Architecture (Phase 4C)

TracePilot AI pushes committed monitoring updates from `apps/worker` and `apps/api` to authorized React dashboards using **Redis Pub/Sub** and **Socket.IO `4.8.1`** attached directly to the existing Express HTTP server.

```mermaid
flowchart LR
    Worker["apps/worker<br/>monitoring.processor.ts"] -->|"1. Commit TX"| PG["PostgreSQL 16"]
    Worker -->|"2. PUBLISH (post-commit)"| Pub["Redis Pub/Sub<br/>tracepilot:monitoring:events"]
    API["apps/api<br/>realtime.server.ts"] -->|"3. Subscribe & route"| Rooms["Scoped Socket.IO Rooms<br/>mon:env:* / mon:svc:*"]
    Rooms -->|"4. monitoring:event"| Web["apps/web<br/>RealtimeProvider + TanStack Query"]
    Web -.->|"Reconcile on reconnect"| API
```

## Security & Authorization
- Handshake auth reads **only** `socket.handshake.auth.token` (never URL query strings).
- Validates HS256 JWT signature/claims, active session, active user, and verified email before accepting connection.
- `monitoring:subscribe` validates UUIDs, checks live DB workspace membership + `SERVICE_READ` permission, and verifies parent project/environment/service existence inside the requested workspace before joining server-computed rooms.
- Periodic revalidation (`revalidateIntervalMs`) disconnects revoked/expired sessions and leaves rooms immediately on access loss, emitting `monitoring:revoked`.
- Events are compact and secret-free (identifiers, status, outcome, HTTP code, latency, timestamps only).

## Frontend Lifecycle & Fallback
- One managed Socket.IO connection per tab via `monitoringSocket` (`apps/web/src/lib/realtime/socket-client.ts`).
- Deduplicates `eventId`s (ring buffer of 500), ignores events outside active scope, batches rapid query invalidations (`250ms`), and reconciles via REST after reconnect.
- Displays accurate `Live`, `Connecting`, `Reconnecting`, and `Offline` states; activates bounded `15s` polling fallback **only** when not `live`.

## Phase 4B Coverage Accounting Fix
- `computeExpectedCheckAccounting()` in `packages/monitoring/src/scheduling.ts` counts distinct anchored slots starting with the immediate `t=0` slot at `window.startedAt`, using half-open `[startedAt, endedAt)` for closed windows to prevent boundary double-counting.
- `health-check.service.ts` computes `totalExpectedChecks` with `pendingGraceMs: 0` against `[from, to]` (matching the completed numerator) and computes `missingChecks` separately using `pendingGraceMs: 10_000`.
- Removed the misleading `Math.min(100, ...)` cap so coverage discrepancies remain visible instead of masked.
