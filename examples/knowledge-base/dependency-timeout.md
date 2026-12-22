# Dependency service timeout and recovery

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose dependency service timeout and recovery using local observability evidence.

## Typical symptoms and common log patterns
upstream timeout; ETIMEDOUT; circuit open; HTTP 503.

## Relevant metrics
dependency latency, error rates, retry count, circuit state.

## Possible causes
downstream service slow or unavailable, DNS, retry amplification.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Identify dependency via traces and logs; compare timeout budgets and retry counts; check registered target health.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Restore dependency or temporarily reduce caller load; use bounded retries and safe circuit-breaker recovery.

## Verification steps
Dependency health and latency recover; retries and errors normalize.

## Prevention recommendations
Define timeouts, backoff, and dependency health checks.

## Related topics
HTTP 5xx, gateway 504, high latency.
