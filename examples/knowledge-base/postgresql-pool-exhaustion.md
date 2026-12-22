# PostgreSQL connection pool exhaustion

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose postgresql connection pool exhaustion using local observability evidence.

## Typical symptoms and common log patterns
pool acquisition timeout; remaining connection slots are reserved; HTTP 503.

## Relevant metrics
pool active/idle/waiting connections, acquisition latency, pg_stat_activity.

## Possible causes
pool limit too small, leaked client releases, long transactions.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Compare waiting callers to max pool size; inspect pg_stat_activity for idle in transaction and long active sessions; correlate request IDs.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Release leaked clients through finally blocks; bound transaction duration; reduce traffic safely before changing pool limits.

## Verification steps
Waiting count returns to zero, acquisition latency and 503 rates fall.

## Prevention recommendations
Use bounded pool sizes, transaction timeouts and connection release monitoring.

## Related topics
Connection timeouts, slow database queries.
