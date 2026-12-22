# Monitoring Statistics & Time-Series API (Phase 4B)

All endpoints extend the existing Phase 4A service base path:
```text
/api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/services/:serviceId
```

Require valid Bearer JWT, verified email, active workspace membership (`404` for unauthorized/cross-workspace/archived), and `HEALTH_HISTORY_READ` permission (`ADMIN`, `DEVELOPER`, `VIEWER`).

---

## 1. `GET /statistics` — Scheduled Availability & Latency Statistics

Computes statistics **exclusively from eligible `SCHEDULED` checks** (excludes `MANUAL` checks, `INTERNAL_ERROR`, and `TARGET_DISALLOWED`).

**Query Params:**
- `range`: `1h` | `6h` | `24h` | `7d` | `30d` (default `24h`)
- Optional ISO 8601 `from` and `to` (`from < to`)

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "statistics": {
      "serviceId": "uuid",
      "range": "24h",
      "from": "2026-12-19T12:00:00.000Z",
      "to": "2026-12-20T12:00:00.000Z",
      "methodology": "observed_scheduled_checks",
      "hasSufficientData": true,
      "totalExpectedChecks": 2880,
      "totalCompletedChecks": 2875,
      "successfulChecks": 2860,
      "failedChecks": 15,
      "missingChecks": 5,
      "monitoringCoveragePercentage": 99.83,
      "scheduledSuccessPercentage": 99.48,
      "averageLatencyMs": 14,
      "minLatencyMs": 4,
      "maxLatencyMs": 1012,
      "p50LatencyMs": 11,
      "p95LatencyMs": 28,
      "p99LatencyMs": 95,
      "lastSuccessfulAt": "2026-12-20T11:59:45.000Z",
      "lastFailedAt": "2026-12-20T11:12:30.000Z",
      "currentConsecutiveFailures": 0
    }
  },
  "requestId": "req_..."
}
```

### Formulas & Honesty Rules
- **Expected Checks:** Sum of `FLOOR(activeWindowDurationMs / (checkIntervalSeconds * 1000))` across all `service_monitoring_windows` overlapping `[max(from, createdAt), min(to, archivedAt ?? to)]` where `isEnabled = true`. Paused intervals and pre-creation/post-archive spans are excluded.
- **Missing Checks:** `max(0, totalExpectedChecks - totalCompletedChecks)`
- **Monitoring Coverage %:** `min(100, round(totalCompletedChecks / totalExpectedChecks * 10000) / 100)`, or `null` when `totalExpectedChecks === 0`.
- **Scheduled Success %:** `round(successfulChecks / totalCompletedChecks * 10000) / 100`, or `null` when `totalCompletedChecks === 0`.
- **Percentiles (`p50`, `p95`, `p99`):** Computed directly in PostgreSQL via `PERCENTILE_CONT(...) WITHIN GROUP (ORDER BY latency_ms)`.
- **Empty Dataset:** Returns `hasSufficientData: false` and `null` for percentages and latency metrics (never reports `100%` without observations).

---

## 2. `GET /timeseries` — Gap-Free Historical Time-Series

Uses PostgreSQL `date_bin()` + `generate_series()` to return chart-ready buckets without loading raw rows into application memory.

**Query Params:**
- `range`: `1h` | `6h` | `24h` | `7d` | `30d` (default `24h`)
- `bucket`: `1m` | `5m` | `15m` | `1h` | `1d` (optional; defaults to `1m`/`5m`/`15m`/`1h`/`1d` by range)
- Optional ISO 8601 `from` and `to`
- Enforces max **`360` buckets** per request (`400 VALIDATION_ERROR` for invalid combos like `range=30d&bucket=1m`).

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "timeseries": {
      "serviceId": "uuid",
      "range": "1h",
      "bucket": "15m",
      "from": "2026-12-20T11:00:00.000Z",
      "to": "2026-12-20T12:00:00.000Z",
      "buckets": [
        {
          "timestamp": "2026-12-20T11:00:00.000Z",
          "successfulChecks": 0,
          "failedChecks": 0,
          "totalChecks": 0,
          "averageLatencyMs": null,
          "p95LatencyMs": null,
          "successPercentage": null,
          "monitoringCoverage": false
        },
        {
          "timestamp": "2026-12-20T11:45:00.000Z",
          "successfulChecks": 4,
          "failedChecks": 1,
          "totalChecks": 5,
          "averageLatencyMs": 21,
          "p95LatencyMs": 78,
          "successPercentage": 80,
          "monitoringCoverage": true
        }
      ]
    }
  },
  "requestId": "req_..."
}
```

Empty buckets return `averageLatencyMs: null`, `p95LatencyMs: null`, `successPercentage: null`, and `monitoringCoverage: false` — never fabricating zero latency.

---

## 3. `GET /latest-check` — Latest Recorded Health Check

Returns the most recent persisted `health_checks` record (either `MANUAL` or `SCHEDULED`, explicitly labelled via `triggerType`) or `{ check: null }` if no checks exist yet.
