# 12 — Incident Management & Notification Lifecycle

## What It Is

TracePilot AI automatically turns repeated health failures, error bursts, or elevated latency into tracked **incidents** with timelines, optimistic concurrency, automatic recovery detection, in-app notifications, and email delivery through Mailpit.

---

## Why This Matters

Raw logs and health pings flood engineers with noise. Incident management **deduplicates** ongoing outages into one record, records every status change on a timeline, notifies only subscribers respecting their preferences, and resolves automatically once health returns.

---

## Lifecycle #5 — Triggering & Resolving an Incident

```mermaid
flowchart TD
  H["Worker detects failed health checks / error burst"] --> E["incident-evaluator.ts checks rule thresholds"]
  E -->|No active incident & breach >= open threshold| O["INSERT incidents (OPEN) + timeline CREATED_AUTO"]
  O --> N1["enqueueAutoIncidentNotifications (INCIDENT_CREATED)"]
  N1 --> RT1["Redis Pub/Sub -> Socket.IO notification & bell badge"]
  N1 --> EM1["email_deliveries (PENDING) -> BullMQ -> Mailpit"]
  E -->|Active incident & breach continues| U["Timeline COMMENT_ADDED (no duplicate alert spam)"]
  E -->|Active incident & healthy >= recovery windows| R["UPDATE incidents SET status='RESOLVED' WHERE status<>'RESOLVED'"]
  R --> N2["enqueueAutoIncidentNotifications (INCIDENT_RESOLVED)"]
  N2 --> RT2["Redis Pub/Sub -> Socket.IO incident.resolved + notification"]
```

---

## Actual Code Excerpt: Auto-Resolution Notification Fix

In [apps/worker/src/monitoring/incident-evaluator.ts](file:///D:/TracePilot%20AI/apps/worker/src/monitoring/incident-evaluator.ts#L828-L842), we fixed a real defect where automatic resolution updated PostgreSQL and Socket.IO but did not emit `INCIDENT_RESOLVED` notifications:

```ts
              await enqueueAutoIncidentNotifications(
                pool,
                {
                  workspaceId: svc.workspace_id,
                  projectId: svc.project_id,
                  environmentId: svc.environment_id,
                  incidentId: active.id,
                  type: 'INCIDENT_RESOLVED',
                  severity: active.severity as IncidentRealtimeEvent['severity'],
                  title: `Resolved: ${active.title}`,
                  message: `Automatically resolved after ${rule.consecutiveRecoveryWindows} healthy window(s) for ${svc.name}.`,
                  dedupeKey: `incident:${active.id}:auto-resolved:${now.toISOString().slice(0, 16)}`,
                },
                logger,
              );
```

**Explanation:** Notice the **`dedupeKey`** (`incident:${active.id}:auto-resolved:YYYY-MM-DDTHH:mm`). Combined with the atomic `WHERE status <> 'RESOLVED'` update, this guarantees engineers receive **one** recovery notification—never alert storms.

---

## Deterministic Incident Duration (Evidence Builder)

When preparing evidence for an AI investigation, `apps/api/src/modules/investigations/evidence-builder.ts` computes the **exact elapsed duration** from `incident.openedAt` and `incident.resolvedAt` (`source: 'deterministic-duration'`) and notes that recorded incident duration can differ from underlying outage duration (because of evaluation/recovery window thresholds). That prevents `qwen3:4b` from confusing a state count (`1`) with duration (`1 second`)!

---

## What Happens When Email Fails?

- SMTP failures never roll back incident creation or stop monitoring.
- BullMQ retries email jobs with exponential backoff while in-app notifications appear immediately via PostgreSQL + Socket.IO.

---

## Common Mistakes

1. **Creating a new incident row on every failed probe** instead of deduplicating against active (`OPEN`/`ACKNOWLEDGED`) incidents.
2. **Sending plaintext secrets or raw stack traces in email alerts:** TracePilot sends safe summary metadata + a link back to the authenticated dashboard.
3. **Forgetting recovery notifications** so engineers stay stressed thinking an outage is still active.

---

## Practical Exercises

1. Run `npm run test:incidents` and `npm run test:notifications` against real PostgreSQL.
2. Trigger a controlled outage with `npm run demo:unhealthy`, observe the `INCIDENT_CREATED` bell badge and Mailpit alert, then run `npm run demo:healthy` and verify `INCIDENT_RESOLVED`.
3. Toggle off email preferences in Settings and confirm in-app notifications still appear while emails are skipped.

---

## Interview Questions & Answers

- **Beginner:** *Why use a `dedupeKey` when inserting notifications?*  
  **Answer:** Retries or overlapping worker ticks could fire twice; a unique deduplication key ensures users get notified once per event.
- **Intermediate:** *How does optimistic concurrency protect incident acknowledgment and resolution?*  
  **Answer:** Updates include `version = version + 1` and status guards in `WHERE`, preventing two engineers (or an engineer and the worker) from silently overwriting each other's state change.
- **Advanced:** *Why calculate incident duration deterministically in TypeScript instead of letting the LLM subtract timestamps?*  
  **Answer:** Small LLMs frequently misread timestamps or confuse counts with durations. Deterministic pre-computation eliminates arithmetic hallucinations and keeps evidence verifiable.
