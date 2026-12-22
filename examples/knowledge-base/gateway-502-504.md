# HTTP 502 and 504 gateway failures

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose http 502 and 504 gateway failures using local observability evidence.

## Typical symptoms and common log patterns
502 Bad Gateway; 504 Gateway Timeout; upstream prematurely closed connection.

## Relevant metrics
gateway upstream connect/read latency, response codes, backend availability.

## Possible causes
upstream down, slow dependency, proxy timeout.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Correlate gateway request ID with upstream access logs; compare 502 connection failures to 504 response timeouts.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Restore healthy upstream instances or review timeout budgets after diagnosis.

## Verification steps
Gateway 502/504 rate declines and upstream probes succeed.

## Prevention recommendations
Use health-aware routing and coherent timeout budgets.

## Related topics
HTTP 5xx, dependency timeout.
