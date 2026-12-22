# Slow database queries

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose slow database queries using local observability evidence.

## Typical symptoms and common log patterns
statement timeout; slow query duration; lock wait.

## Relevant metrics
query duration p95, lock wait time, rows scanned, pg_stat_statements.

## Possible causes
missing indexes, lock contention, expensive joins.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Identify normalized slow query fingerprints; use EXPLAIN without executing writes; inspect locks and query plans.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Tune predicates/indexes after review, shorten transactions, consider rollback of recent query change.

## Verification steps
Query latency and lock waits decrease under equivalent load.

## Prevention recommendations
Track query plans and latency by operation.

## Related topics
Pool exhaustion, high latency.
