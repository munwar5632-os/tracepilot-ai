# Redis memory pressure

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose redis memory pressure using local observability evidence.

## Typical symptoms and common log patterns
OOM command not allowed; maxmemory; eviction.

## Relevant metrics
used_memory, maxmemory, evicted_keys, rejected writes.

## Possible causes
unbounded keys, persistence overhead, TTL missing.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Inspect INFO memory and key TTL statistics; distinguish maxmemory from system RAM; inspect eviction policy.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Reduce producer load and expire known disposable keys under approval; preserve queue data.

## Verification steps
OOM errors cease and queue data remains intact.

## Prevention recommendations
Retention limits and memory alerts.

## Related topics
Redis connectivity, BullMQ backlog.
