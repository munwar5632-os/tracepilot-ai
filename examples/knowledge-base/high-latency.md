# High application response latency

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose high application response latency using local observability evidence.

## Typical symptoms and common log patterns
request duration exceeded; p95 latency high; slow response.

## Relevant metrics
p50 p95 p99 latency, throughput, event loop lag, dependency timings.

## Possible causes
slow queries, queueing, CPU contention, downstream latency.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Compare percentile distributions with request rates; break down service and dependency timings.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Address measured bottleneck, reduce load if needed; validate timeout settings.

## Verification steps
p95 and p99 fall at comparable throughput.

## Prevention recommendations
Instrument operation latency and set realistic SLOs.

## Related topics
Slow database queries, high CPU.
