# Node.js memory leak investigation

Demonstration runbook for TracePilot AI.

## Purpose
Diagnose node.js memory leak investigation using local observability evidence.

## Typical symptoms and common log patterns
JavaScript heap out of memory; OutOfMemoryError; repeated garbage collection.

## Relevant metrics
heapUsed, RSS, GC pauses, memory trend over time.

## Possible causes
retained references, unbounded cache, listeners, buffers.

## Diagnostic checks and safe investigation
1. Confirm the affected service and historical time window.
2. Compare heap usage after GC over time; inspect heap snapshots only in safe isolated environments; identify retained objects.
3. Preserve observations and compare with a healthy baseline.

## Recovery considerations
Limit unbounded cache or listener lifetime; restart only after preserving diagnostic evidence.

## Verification steps
Heap post-GC stabilizes under steady workload.

## Prevention recommendations
Bound caches, remove listeners and profile allocations.

## Related topics
High CPU, latency.
