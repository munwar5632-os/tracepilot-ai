# BullMQ queue backlog investigation

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose bullmq queue backlog investigation using local observability evidence.

## Typical symptoms and common log patterns
waiting jobs increasing; stalled job; retry exhausted; queue backlog.

## Relevant metrics
waiting/active/delayed counts, oldest job age, throughput, failed attempts.

## Possible causes
worker unavailable, slow jobs, Redis connectivity, worker concurrency insufficient.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Check queue counts and worker runtime; inspect failure categories and processing time; confirm Redis ping.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Restore workers and resolve bottleneck; retry only idempotent failed jobs under approval.

## Verification steps
Oldest waiting age and backlog decrease without duplicates.

## Prevention recommendations
Bound job concurrency and retries; alert on oldest job age.

## Related topics
Redis connectivity, dependency timeouts.
