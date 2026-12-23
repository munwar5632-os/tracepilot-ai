# 09 — Monitoring Engine & SSRF Safety

## What It Is

The monitoring engine schedules periodic HTTP probes against registered services, protects the host from **SSRF (Server-Side Request Forgery)** attacks, classifies results (`SUCCESS`/`FAILURE`/`INTERNAL_ERROR`/`TARGET_DISALLOWED`), and transitions each service's health state deterministically.

---

## Shared Pure Logic (`packages/monitoring/`)

Keeping the policy validator, HTTP prober, and health state machine inside `packages/monitoring/` means `apps/api` (when registering a service) and `apps/worker` (when probing it) share **exact identical rules**.

---

## Actual Code Excerpt: SSRF Policy Checks

From [packages/monitoring/src/target-policy.ts](file:///D:/TracePilot%20AI/packages/monitoring/src/target-policy.ts#L40-L60):

```ts
/**
 * Unconditionally forbidden addresses (metadata, unspecified, link-local, multicast).
 */
export function isAlwaysBlockedAddress(address: string): boolean {
  const lower = address.toLowerCase();
  if (lower === '::' || lower === '0:0:0:0:0:0:0:0') return true;
  if (lower.startsWith('fe80:') || lower.startsWith('ff')) return true;
  if (lower.startsWith('::ffff:')) {
    return isAlwaysBlockedAddress(lower.slice('::ffff:'.length));
  }
  const octets = parseIpv4Octets(lower);
  if (!octets) return false;
  const [a, b] = octets;
  // Unspecified 0.0.0.0/8, link-local/metadata 169.254.0.0/16, multicast/reserved 224.0.0.0/4+
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a !== undefined && a >= 224) return true;
  return false;
}
```

**Explanation:** Notice IPv4-mapped IPv6 addresses (`::ffff:169.254.169.254`) are unwrapped recursively so attackers cannot bypass IPv4 blocklists with IPv6 notation. Localhost (`127.0.0.1:4200`) is blocked **unless** explicitly permitted by `MONITORING_ALLOW_LOOPBACK_TARGETS=true` and `MONITORING_APPROVED_TARGETS`.

---

## Actual Code Excerpt: Deterministic Health State Machine

From [packages/monitoring/src/health-state.ts](file:///D:/TracePilot%20AI/packages/monitoring/src/health-state.ts#L39-L74):

```ts
  if (input.outcome === 'SUCCESS') {
    const nextSuccesses = input.consecutiveSuccesses + 1;
    if (input.currentStatus === 'DOWN') {
      const recovered = nextSuccesses >= recoveryThreshold;
      return {
        applied: true,
        nextStatus: recovered ? 'HEALTHY' : 'DOWN',
        consecutiveFailures: 0,
        consecutiveSuccesses: nextSuccesses,
        updateLastSuccessfulAt: true,
        updateLastFailedAt: false,
      };
    }
```

**Explanation:** A service does **not** flap between `DOWN` and `HEALTHY` on one lucky ping:
- It takes **`failureThreshold` consecutive failures** (default `3`) to mark `DOWN`.
- It takes **`recoveryThreshold` consecutive successes** (default `2`) to mark `HEALTHY` again.
- `INTERNAL_ERROR` and `TARGET_DISALLOWED` do **not** increment failure counters, so a worker bug never pages engineers for a false outage.

---

## Lifecycle #3 — Detecting an Application Failure

```mermaid
flowchart TD
  S["Worker Scheduler checks due services"] --> P["Validate target URL & DNS (SSRF policy)"]
  P -->|Blocked| D["Record TARGET_DISALLOWED (no health counter change)"]
  P -->|Allowed| H["HTTP GET/HEAD probe with strict timeout"]
  H -->|200 OK| OK["consecutiveSuccesses + 1"]
  H -->|503 / ECONNREFUSED / Timeout| F["consecutiveFailures + 1"]
  F -->|< failureThreshold| DEG["Status: DEGRADED"]
  F -->|>= failureThreshold| DOWN["Status: DOWN"]
  OK & DEG & DOWN --> DB["Persist health_checks + update services"]
  DB --> RT["Publish health event to Redis Pub/Sub -> Socket.IO"]
```

---

## Common Mistakes

1. **Following HTTP redirects blindly:** An attacker's `https://public.example.com/health` could `302` redirect to `http://169.254.169.254/latest/meta-data/`. Always re-validate or disable redirects.
2. **Counting single transient timeouts as `DOWN`:** Use `failureThreshold` and `recoveryThreshold` hysteresis.
3. **Allowing arbitrary ports or `file://` URLs:** Restrict strictly to `http:` and `https:`.

---

## Practical Exercises

1. Run `npm --workspace=@tracepilot/monitoring run test` and inspect `target-policy.test.ts` and `health-state.test.ts`.
2. Switch `demo-service` with `npm run demo:unhealthy`, watch the service transition `HEALTHY -> DEGRADED -> DOWN`, then restore it with `npm run demo:healthy`.
3. Explain why `packages/monitoring/src/target-policy.ts` checks `isPrivateOrUniqueLocalAddress` separately from `isAlwaysBlockedAddress`.

---

## Interview Questions & Answers

- **Beginner:** *What is SSRF and why is a monitoring platform uniquely exposed to it?*  
  **Answer:** Server-Side Request Forgery tricks the server into making HTTP requests to internal endpoints (databases, cloud metadata `169.254.169.254`, localhost admin APIs) because the platform accepts user-supplied URLs to monitor.
- **Intermediate:** *What is hysteresis in alerting/health state machines?*  
  **Answer:** Requiring different or consecutive thresholds to enter (`failureThreshold=3`) and exit (`recoveryThreshold=2`) a failure state to stop noisy flapping alerts.
- **Advanced:** *How does DNS rebinding defeat naive SSRF checks?*  
  **Answer:** Checking the URL string at registration time isn't enough because DNS can resolve to a public IP during registration and flip to `127.0.0.1` at probe time. Re-validating resolved IPs on every probe closes that gap.
