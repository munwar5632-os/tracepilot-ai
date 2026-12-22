# Redis connectivity failures

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose redis connectivity failures using local observability evidence.

## Typical symptoms and common log patterns
Redis ECONNREFUSED; Connection is closed; socket hang up.

## Relevant metrics
Redis ping latency, reconnects, client connections, queue failures.

## Possible causes
Redis process stopped, bad endpoint, network or auth mismatch.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Check local configured Redis endpoint with PING; review connection status and bounded retry configuration; inspect worker health.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Restore approved Redis service and verify authentication; avoid flushing queues.

## Verification steps
PING returns PONG and BullMQ jobs resume.

## Prevention recommendations
Monitor reconnect counts and use bounded backoff.

## Related topics
BullMQ backlog, dependency timeouts.
