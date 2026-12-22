# PostgreSQL connection timeouts

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose postgresql connection timeouts using local observability evidence.

## Typical symptoms and common log patterns
connect ETIMEDOUT; connection acquisition timeout; ECONNREFUSED.

## Relevant metrics
TCP connection latency, database availability, DNS lookup, connection establishment failures.

## Possible causes
database process unavailable, firewall or DNS, exhausted connection limit.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Check approved database host resolution and listening port; distinguish connection establishment from pool wait; inspect server connection counts.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Correct local connection configuration or restore database availability; use bounded retries.

## Verification steps
Connection probe succeeds and application connection timeout rate drops.

## Prevention recommendations
Monitor connect latency and pool waiting separately.

## Related topics
Pool exhaustion, dependency timeouts.
