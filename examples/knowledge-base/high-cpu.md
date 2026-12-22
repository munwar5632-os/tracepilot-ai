# High process CPU utilization

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose high process cpu utilization using local observability evidence.

## Typical symptoms and common log patterns
CPU saturation; event loop lag; throttling.

## Relevant metrics
process.cpuUsage, CPU percent, load, event loop delay.

## Possible causes
busy loops, excessive serialization, expensive regex, GC.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Correlate CPU spikes with request rate; use sampling profiler on controlled workload; inspect GC and hot functions.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Reduce excessive work or concurrency and deploy reviewed fix.

## Verification steps
CPU and event-loop delay improve at representative throughput.

## Prevention recommendations
Monitor CPU per request and profile before scaling.

## Related topics
Node memory leak, high latency.
