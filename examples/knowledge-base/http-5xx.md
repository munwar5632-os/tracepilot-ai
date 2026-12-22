# Elevated HTTP 5xx error rates

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose elevated http 5xx error rates using local observability evidence.

## Typical symptoms and common log patterns
HTTP 500, 503 Service Unavailable, unhandled exception.

## Relevant metrics
5xx request rate, request throughput, error count by route.

## Possible causes
application regression, exhausted capacity, dependency failure.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Group errors by route and exception; compare recent deploys; inspect correlated logs and dependency health.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Rollback a confirmed faulty change or reduce traffic with approval; avoid blind restarts.

## Verification steps
5xx rate returns to baseline with representative traffic.

## Prevention recommendations
Track errors by route and dependency; exercise failure paths.

## Related topics
Gateway failures, high latency.
