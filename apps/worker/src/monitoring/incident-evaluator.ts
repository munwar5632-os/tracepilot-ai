import crypto from 'node:crypto';
import { INCIDENT_EVENTS_CHANNEL, type IncidentRealtimeEvent } from '@tracepilot/monitoring';
import type { Redis } from 'ioredis';
import type pg from 'pg';
import type { Logger } from 'pino';

const DEFAULT_BOUNDS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000];

const SECRET_RE =
  /\b(authorization|bearer|cookie|set-cookie|x-api-key|api[_-]?key|password|passwd|secret|token|jwt)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi;

function sanitizeSnippet(input: string, maxLen = 220): string {
  const scrubbed = input.replace(SECRET_RE, '$1$2[REDACTED]');
  return scrubbed.length > maxLen ? `${scrubbed.slice(0, maxLen - 1)}…` : scrubbed;
}

type RuleType =
  | 'SERVICE_DOWN'
  | 'SERVICE_DEGRADED'
  | 'HIGH_SERVER_ERROR_RATE'
  | 'HIGH_LATENCY'
  | 'ERROR_LOG_BURST'
  | 'HIGH_CPU_USAGE'
  | 'HIGH_MEMORY_USAGE';

interface EffectiveRule {
  ruleType: RuleType;
  isEnabled: boolean;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  thresholdValue: number;
  evaluationWindowSeconds: number;
  minSampleSize: number;
  consecutiveTriggerWindows: number;
  consecutiveRecoveryWindows: number;
  cooldownSeconds: number;
  unit: string;
  label: string;
}

const BUILTIN_DEFAULTS: Record<RuleType, EffectiveRule> = {
  SERVICE_DOWN: {
    ruleType: 'SERVICE_DOWN',
    isEnabled: true,
    severity: 'CRITICAL',
    thresholdValue: 1,
    evaluationWindowSeconds: 60,
    minSampleSize: 1,
    consecutiveTriggerWindows: 1,
    consecutiveRecoveryWindows: 1,
    cooldownSeconds: 60,
    unit: 'state',
    label: 'Service down',
  },
  SERVICE_DEGRADED: {
    ruleType: 'SERVICE_DEGRADED',
    isEnabled: true,
    severity: 'MEDIUM',
    thresholdValue: 1,
    evaluationWindowSeconds: 60,
    minSampleSize: 1,
    consecutiveTriggerWindows: 2,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 180,
    unit: 'windows',
    label: 'Service degraded',
  },
  HIGH_SERVER_ERROR_RATE: {
    ruleType: 'HIGH_SERVER_ERROR_RATE',
    isEnabled: true,
    severity: 'HIGH',
    thresholdValue: 10,
    evaluationWindowSeconds: 60,
    minSampleSize: 20,
    consecutiveTriggerWindows: 2,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 300,
    unit: '%',
    label: 'High HTTP 5xx error rate',
  },
  HIGH_LATENCY: {
    ruleType: 'HIGH_LATENCY',
    isEnabled: true,
    severity: 'MEDIUM',
    thresholdValue: 1000,
    evaluationWindowSeconds: 60,
    minSampleSize: 20,
    consecutiveTriggerWindows: 2,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 300,
    unit: 'ms',
    label: 'High P95 latency',
  },
  ERROR_LOG_BURST: {
    ruleType: 'ERROR_LOG_BURST',
    isEnabled: true,
    severity: 'HIGH',
    thresholdValue: 10,
    evaluationWindowSeconds: 60,
    minSampleSize: 1,
    consecutiveTriggerWindows: 1,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 180,
    unit: 'logs',
    label: 'Error log burst',
  },
  HIGH_CPU_USAGE: {
    ruleType: 'HIGH_CPU_USAGE',
    isEnabled: false,
    severity: 'HIGH',
    thresholdValue: 85,
    evaluationWindowSeconds: 60,
    minSampleSize: 1,
    consecutiveTriggerWindows: 3,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 300,
    unit: '% (1-core)',
    label: 'High process CPU usage',
  },
  HIGH_MEMORY_USAGE: {
    ruleType: 'HIGH_MEMORY_USAGE',
    isEnabled: false,
    severity: 'HIGH',
    thresholdValue: 512,
    evaluationWindowSeconds: 60,
    minSampleSize: 1,
    consecutiveTriggerWindows: 3,
    consecutiveRecoveryWindows: 2,
    cooldownSeconds: 300,
    unit: 'MB RSS',
    label: 'High process memory (RSS)',
  },
};

function computeP95(counts: number[]): number | null {
  if (counts.length !== DEFAULT_BOUNDS_MS.length + 1) return null;
  const total = counts.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  const rank = 0.95 * total;
  let cum = 0;
  let prev = 0;
  for (let i = 0; i < counts.length; i++) {
    const c = counts[i] ?? 0;
    cum += c;
    if (cum >= rank) {
      if (i >= DEFAULT_BOUNDS_MS.length) return DEFAULT_BOUNDS_MS[DEFAULT_BOUNDS_MS.length - 1]!;
      const upper = DEFAULT_BOUNDS_MS[i]!;
      if (c <= 0) return Math.round(upper * 100) / 100;
      return Math.round((prev + (upper - prev) * ((rank - (cum - c)) / c)) * 100) / 100;
    }
    prev = DEFAULT_BOUNDS_MS[i]!;
  }
  return DEFAULT_BOUNDS_MS[DEFAULT_BOUNDS_MS.length - 1]!;
}

export async function enqueueAutoIncidentNotifications(
  pool: pg.Pool,
  event: {
    workspaceId: string;
    projectId: string;
    environmentId: string;
    incidentId: string;
    type: 'INCIDENT_CREATED' | 'INCIDENT_RESOLVED';
    severity: string;
    title: string;
    message: string;
    dedupeKey: string;
  },
  logger: Logger,
): Promise<void> {
  const rankMap: Record<string, number> = { INFO: 0, LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
  const eventRank = rankMap[event.severity] ?? 2;
  const linkUrl = `/workspaces/${event.workspaceId}/projects/${event.projectId}/environments/${event.environmentId}/incidents`;
  try {
    const members = await pool.query<{
      user_id: string;
      in_app_enabled: boolean | null;
      email_enabled: boolean | null;
      min_severity: string | null;
      notify_created: boolean | null;
      notify_resolved: boolean | null;
    }>(
      `SELECT wm.user_id, p.in_app_enabled, p.email_enabled, p.min_severity,
              p.notify_incident_created AS notify_created,
              p.notify_incident_resolved AS notify_resolved
       FROM workspace_members wm
       LEFT JOIN user_notification_preferences p ON p.user_id = wm.user_id
       WHERE wm.workspace_id = $1`,
      [event.workspaceId],
    );
    for (const m of members.rows) {
      const enabled =
        event.type === 'INCIDENT_CREATED'
          ? (m.notify_created ?? true)
          : (m.notify_resolved ?? true);
      if (!enabled) continue;
      if (eventRank < (rankMap[m.min_severity ?? 'MEDIUM'] ?? 2)) continue;
      const inApp = m.in_app_enabled ?? true;
      const email = m.email_enabled ?? true;
      if (!inApp && !email) continue;

      const inserted = await pool.query<{ id: string }>(
        `INSERT INTO notifications (
           user_id, workspace_id, project_id, environment_id,
           type, severity, title, message, link_url, resource_type, resource_id, dedupe_key
         ) VALUES ($1,$2,$3,$4,$5::notification_type,$6::notification_severity,$7,$8,$9,'INCIDENT',$10,$11)
         ON CONFLICT (user_id, dedupe_key) DO NOTHING
         RETURNING id`,
        [
          m.user_id,
          event.workspaceId,
          event.projectId,
          event.environmentId,
          event.type,
          event.severity,
          event.title.slice(0, 180),
          event.message.slice(0, 500),
          linkUrl,
          event.incidentId,
          event.dedupeKey.slice(0, 180),
        ],
      );
      const notifId = inserted.rows[0]?.id;
      if (notifId && email) {
        const deliv = await pool.query<{ id: string }>(
          `INSERT INTO email_deliveries (user_id, type, status, correlation_id, expires_at, updated_at)
           VALUES ($1, 'ALERT_NOTIFICATION', 'PENDING', $2, now() + interval '1 day', now())
           RETURNING id`,
          [m.user_id, `auto-${event.incidentId}`],
        );
        if (deliv.rows[0]?.id) {
          await pool.query(`UPDATE notifications SET email_delivery_id = $1 WHERE id = $2`, [
            deliv.rows[0].id,
            notifId,
          ]);
        }
      }
    }
  } catch (err) {
    logger.warn(
      { incidentId: event.incidentId, err: err instanceof Error ? err.message : String(err) },
      'Worker auto-incident notification deferred',
    );
  }
}

async function publishIncidentEvent(
  redis: Redis | undefined,
  event: IncidentRealtimeEvent,
  logger: Logger,
): Promise<void> {
  if (!redis) return;
  try {
    await redis.publish(INCIDENT_EVENTS_CHANNEL, JSON.stringify(event));
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err), incidentId: event.incidentId },
      'Failed to publish incident realtime event',
    );
  }
}

async function collectEvidenceSnapshot(
  pool: pg.Pool,
  serviceId: string,
  rule: EffectiveRule,
  observedValue: number | null,
  windowStart: Date,
  windowEnd: Date,
  metricsSummary: {
    totalRequests?: number;
    serverErrorRatePercent?: number | null;
    p95LatencyMs?: number | null;
    avgCpuPercent?: number | null;
    avgMemoryRssMb?: number | null;
  } = {},
) {
  const checksRes = await pool.query<{
    id: string;
    outcome: string;
    http_status_code: number | null;
    latency_ms: number | null;
    completed_at: Date;
  }>(
    `SELECT id, outcome, http_status_code, latency_ms, completed_at
     FROM health_checks
     WHERE service_id = $1 AND completed_at <= $2
     ORDER BY completed_at DESC
     LIMIT 5`,
    [serviceId, windowEnd],
  );

  const logsRes = await pool.query<{
    id: string;
    timestamp: Date;
    level: string;
    message: string;
    request_id: string | null;
    trace_id: string | null;
  }>(
    `SELECT id, timestamp, level, message, request_id, trace_id
     FROM log_entries
     WHERE service_id = $1 AND level IN ('ERROR', 'FATAL')
       AND timestamp >= $2 AND timestamp <= $3
     ORDER BY timestamp DESC
     LIMIT 10`,
    [serviceId, windowStart, windowEnd],
  );

  return {
    ruleType: rule.ruleType,
    observedValue,
    thresholdValue: rule.thresholdValue,
    unit: rule.unit,
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    metrics: metricsSummary,
    healthChecks: checksRes.rows.map((c) => ({
      id: c.id,
      outcome: c.outcome,
      httpStatusCode: c.http_status_code,
      latencyMs: c.latency_ms,
      completedAt: c.completed_at.toISOString(),
    })),
    errorLogs: logsRes.rows.map((l) => ({
      id: l.id,
      timestamp: l.timestamp.toISOString(),
      level: l.level,
      message: sanitizeSnippet(l.message),
      requestId: l.request_id,
      traceId: l.trace_id,
    })),
  };
}

/**
 * Pure pg.Pool background incident evaluator for all 7 built-in deterministic rules
 * inside the BullMQ control worker (no Express/Prisma import).
 * Uses `incident_rule_evaluation_states.last_evaluated_window_end` and the partial
 * unique index `incidents_active_auto_dedupe_key` so repeated/concurrent evaluations
 * never double-count or create duplicate incidents, and preserves bounded sanitized
 * evidence snapshots on `incident_timeline_events.metadata`.
 */
export async function runWorkerIncidentEvaluationPass(
  pool: pg.Pool,
  logger: Logger,
  now = new Date(),
  redis?: Redis,
): Promise<{ checked: number; opened: number; updated: number; resolved: number }> {
  let checked = 0;
  let opened = 0;
  let updated = 0;
  let resolved = 0;

  try {
    const servicesRes = await pool.query<{
      id: string;
      workspace_id: string;
      project_id: string;
      environment_id: string;
      name: string;
      is_enabled: boolean;
      current_status: string;
    }>(
      `SELECT id, workspace_id, project_id, environment_id, name, is_enabled, current_status
       FROM monitored_services
       WHERE archived_at IS NULL
       LIMIT 200`,
    );

    const ruleRowsRes = await pool.query<{
      workspace_id: string;
      project_id: string;
      environment_id: string;
      service_id: string | null;
      rule_type: RuleType;
      is_enabled: boolean;
      severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
      threshold_value: number;
      evaluation_window_seconds: number;
      min_sample_size: number;
      consecutive_trigger_windows: number;
      consecutive_recovery_windows: number;
      cooldown_seconds: number;
    }>(
      `SELECT workspace_id, project_id, environment_id, service_id, rule_type,
              is_enabled, severity, threshold_value, evaluation_window_seconds,
              min_sample_size, consecutive_trigger_windows, consecutive_recovery_windows,
              cooldown_seconds
       FROM incident_rules`,
    );

    for (const svc of servicesRes.rows) {
      if (!svc.is_enabled || svc.current_status === 'PAUSED') continue;

      // Resolve effective rules: SERVICE_OVERRIDE > ENVIRONMENT > DEFAULT
      const envRules = new Map<RuleType, (typeof ruleRowsRes.rows)[number]>();
      const svcRules = new Map<RuleType, (typeof ruleRowsRes.rows)[number]>();
      for (const r of ruleRowsRes.rows) {
        if (
          r.workspace_id !== svc.workspace_id ||
          r.project_id !== svc.project_id ||
          r.environment_id !== svc.environment_id
        ) {
          continue;
        }
        if (r.service_id === svc.id) svcRules.set(r.rule_type, r);
        else if (r.service_id === null) envRules.set(r.rule_type, r);
      }

      for (const ruleType of Object.keys(BUILTIN_DEFAULTS) as RuleType[]) {
        const def = BUILTIN_DEFAULTS[ruleType];
        const ov = svcRules.get(ruleType) ?? envRules.get(ruleType);
        const rule: EffectiveRule = ov
          ? {
              ...def,
              isEnabled: ov.is_enabled,
              severity: ov.severity,
              thresholdValue: ov.threshold_value,
              evaluationWindowSeconds: ov.evaluation_window_seconds,
              minSampleSize: ov.min_sample_size,
              consecutiveTriggerWindows: ov.consecutive_trigger_windows,
              consecutiveRecoveryWindows: ov.consecutive_recovery_windows,
              cooldownSeconds: ov.cooldown_seconds,
            }
          : def;

        if (!rule.isEnabled) continue;

        const windowMs = Math.max(15, rule.evaluationWindowSeconds) * 1000;
        const windowEnd = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
        const windowStart = new Date(windowEnd.getTime() - windowMs);

        // Compute observations per instance (empty string '' for service-level rules)
        const observations: Array<{
          instanceId: string;
          value: number | null;
          sampleSize: number;
          metricsSummary?: {
            totalRequests?: number;
            serverErrorRatePercent?: number | null;
            p95LatencyMs?: number | null;
            avgCpuPercent?: number | null;
            avgMemoryRssMb?: number | null;
          };
        }> = [];

        if (ruleType === 'SERVICE_DOWN') {
          if (svc.current_status === 'UNKNOWN') {
            observations.push({ instanceId: '', value: null, sampleSize: 0 });
          } else {
            observations.push({
              instanceId: '',
              value: svc.current_status === 'DOWN' ? 1 : 0,
              sampleSize: 1,
            });
          }
        } else if (ruleType === 'SERVICE_DEGRADED') {
          if (svc.current_status === 'UNKNOWN') {
            observations.push({ instanceId: '', value: null, sampleSize: 0 });
          } else {
            observations.push({
              instanceId: '',
              value: svc.current_status === 'DEGRADED' ? 1 : 0,
              sampleSize: 1,
            });
          }
        } else if (ruleType === 'ERROR_LOG_BURST') {
          const errLogsRes = await pool.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt
             FROM log_entries
             WHERE service_id = $1 AND level IN ('ERROR', 'FATAL')
               AND timestamp > $2 AND timestamp <= $3`,
            [svc.id, windowStart, windowEnd],
          );
          const cnt = errLogsRes.rows[0]?.cnt ?? 0;
          observations.push({ instanceId: '', value: cnt, sampleSize: Math.max(1, cnt) });
        } else if (ruleType === 'HIGH_SERVER_ERROR_RATE' || ruleType === 'HIGH_LATENCY') {
          const metRes = await pool.query<{
            total_requests: number;
            status_5xx: number;
            histogram_counts: number[];
            cpu_percent: number | null;
            memory_rss_bytes: string | null;
          }>(
            `SELECT total_requests, status_5xx, histogram_counts, cpu_percent, memory_rss_bytes
             FROM service_metric_intervals
             WHERE service_id = $1 AND interval_end > $2 AND interval_end <= $3`,
            [svc.id, windowStart, windowEnd],
          );
          if (metRes.rows.length === 0) {
            observations.push({ instanceId: '', value: null, sampleSize: 0 });
          } else {
            let totalReq = 0;
            let s5xx = 0;
            const hist = new Array<number>(DEFAULT_BOUNDS_MS.length + 1).fill(0);
            let cpuSum = 0;
            let cpuN = 0;
            let rssSum = 0;
            let rssN = 0;
            for (const row of metRes.rows) {
              totalReq += row.total_requests;
              s5xx += row.status_5xx;
              if (
                Array.isArray(row.histogram_counts) &&
                row.histogram_counts.length === hist.length
              ) {
                for (let i = 0; i < hist.length; i++)
                  hist[i] = (hist[i] ?? 0) + (row.histogram_counts[i] ?? 0);
              }
              if (row.cpu_percent !== null) {
                cpuSum += row.cpu_percent;
                cpuN += 1;
              }
              if (row.memory_rss_bytes !== null) {
                rssSum += Number(row.memory_rss_bytes);
                rssN += 1;
              }
            }
            const errRate = totalReq > 0 ? Math.round((s5xx / totalReq) * 10000) / 100 : null;
            const p95 = computeP95(hist);
            observations.push({
              instanceId: '',
              value: ruleType === 'HIGH_SERVER_ERROR_RATE' ? errRate : p95,
              sampleSize: totalReq,
              metricsSummary: {
                totalRequests: totalReq,
                serverErrorRatePercent: errRate,
                p95LatencyMs: p95,
                avgCpuPercent: cpuN > 0 ? Math.round((cpuSum / cpuN) * 100) / 100 : null,
                avgMemoryRssMb:
                  rssN > 0 ? Math.round((rssSum / rssN / (1024 * 1024)) * 10) / 10 : null,
              },
            });
          }
        } else {
          // HIGH_CPU_USAGE / HIGH_MEMORY_USAGE (per instance)
          const metRes = await pool.query<{
            instance_id: string;
            cpu_percent: number | null;
            memory_rss_bytes: string | null;
          }>(
            `SELECT instance_id, cpu_percent, memory_rss_bytes
             FROM service_metric_intervals
             WHERE service_id = $1 AND interval_end > $2 AND interval_end <= $3`,
            [svc.id, windowStart, windowEnd],
          );
          const byInst = new Map<string, typeof metRes.rows>();
          for (const row of metRes.rows) {
            const arr = byInst.get(row.instance_id);
            if (arr) arr.push(row);
            else byInst.set(row.instance_id, [row]);
          }
          for (const [instId, rows] of byInst.entries()) {
            let sum = 0;
            let n = 0;
            for (const r of rows) {
              const v =
                ruleType === 'HIGH_CPU_USAGE'
                  ? r.cpu_percent
                  : r.memory_rss_bytes !== null
                    ? Number(r.memory_rss_bytes) / (1024 * 1024)
                    : null;
              if (v !== null && Number.isFinite(v)) {
                sum += v;
                n += 1;
              }
            }
            const avg = n > 0 ? Math.round((sum / n) * 100) / 100 : null;
            observations.push({
              instanceId: instId,
              value: avg,
              sampleSize: n,
              metricsSummary:
                ruleType === 'HIGH_CPU_USAGE' ? { avgCpuPercent: avg } : { avgMemoryRssMb: avg },
            });
          }
        }

        for (const obs of observations) {
          checked += 1;

          const stateRes = await pool.query<{
            last_evaluated_window_end: Date | null;
            consecutive_breaches: number;
            consecutive_recoveries: number;
            last_triggered_at: Date | null;
          }>(
            `SELECT last_evaluated_window_end, consecutive_breaches, consecutive_recoveries, last_triggered_at
             FROM incident_rule_evaluation_states
             WHERE service_id = $1 AND rule_type = $2 AND instance_id = $3`,
            [svc.id, ruleType, obs.instanceId],
          );
          const st = stateRes.rows[0];

          // Duplicate window guard
          if (st?.last_evaluated_window_end && st.last_evaluated_window_end >= windowEnd) {
            continue;
          }

          // Missing telemetry or insufficient sample size MUST NOT breach or recover
          if (obs.value === null || obs.sampleSize < rule.minSampleSize) {
            continue;
          }

          const isBreach = obs.value >= rule.thresholdValue;
          const activeRes = await pool.query<{
            id: string;
            status: string;
            severity: string;
            title: string;
          }>(
            `SELECT id, status, severity, title FROM incidents
             WHERE service_id = $1 AND rule_type = $2
               AND COALESCE(instance_id, '') = $3
               AND status <> 'RESOLVED'
             LIMIT 1`,
            [svc.id, ruleType, obs.instanceId],
          );
          const active = activeRes.rows[0] ?? null;

          let nextBreaches = isBreach ? (st?.consecutive_breaches ?? 0) + 1 : 0;
          const nextRecoveries = !isBreach ? (st?.consecutive_recoveries ?? 0) + 1 : 0;
          let nextTriggeredAt = st?.last_triggered_at ?? null;

          const inCooldown =
            nextTriggeredAt !== null &&
            now.getTime() - nextTriggeredAt.getTime() < rule.cooldownSeconds * 1000;

          let action: 'OPEN' | 'UPDATE_ACTIVE' | 'RESOLVE' | 'NONE' = 'NONE';
          if (isBreach) {
            if (!active && nextBreaches >= rule.consecutiveTriggerWindows && !inCooldown) {
              action = 'OPEN';
              nextTriggeredAt = now;
            } else if (active) {
              action = 'UPDATE_ACTIVE';
            }
          } else if (active && nextRecoveries >= rule.consecutiveRecoveryWindows) {
            action = 'RESOLVE';
            nextBreaches = 0;
          }

          await pool.query(
            `INSERT INTO incident_rule_evaluation_states (
               workspace_id, project_id, environment_id, service_id, rule_type, instance_id,
               last_evaluated_window_end, consecutive_breaches, consecutive_recoveries,
               last_observed_value, last_triggered_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
             ON CONFLICT (service_id, rule_type, instance_id) DO UPDATE SET
               last_evaluated_window_end = EXCLUDED.last_evaluated_window_end,
               consecutive_breaches = EXCLUDED.consecutive_breaches,
               consecutive_recoveries = EXCLUDED.consecutive_recoveries,
               last_observed_value = EXCLUDED.last_observed_value,
               last_triggered_at = EXCLUDED.last_triggered_at,
               updated_at = NOW()`,
            [
              svc.workspace_id,
              svc.project_id,
              svc.environment_id,
              svc.id,
              ruleType,
              obs.instanceId,
              windowEnd,
              nextBreaches,
              nextRecoveries,
              obs.value,
              nextTriggeredAt,
            ],
          );

          if (action === 'OPEN') {
            const title = `${rule.label}: ${svc.name}${obs.instanceId ? ` (${obs.instanceId})` : ''}`;
            const description = `Observed ${obs.value} ${rule.unit} (threshold ${rule.thresholdValue} ${rule.unit}) across ${rule.consecutiveTriggerWindows} consecutive window(s).`;
            const evidence = await collectEvidenceSnapshot(
              pool,
              svc.id,
              rule,
              obs.value,
              windowStart,
              windowEnd,
              obs.metricsSummary,
            );
            const created = await pool.query<{ id: string }>(
              `INSERT INTO incidents (
                 workspace_id, project_id, environment_id, service_id,
                 rule_type, instance_id, title, description, status, severity, source,
                 trigger_value, threshold_value, updated_at
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'OPEN', $9, 'SYSTEM', $10, $11, NOW())
               ON CONFLICT DO NOTHING
               RETURNING id`,
              [
                svc.workspace_id,
                svc.project_id,
                svc.environment_id,
                svc.id,
                ruleType,
                obs.instanceId || null,
                title,
                description,
                rule.severity,
                obs.value,
                rule.thresholdValue,
              ],
            );
            if (created.rows[0]) {
              await pool.query(
                `INSERT INTO incident_timeline_events (
                   incident_id, workspace_id, actor_type, event_type, summary, to_status, metadata
                 ) VALUES ($1, $2, 'SYSTEM', 'CREATED_AUTO', $3, 'OPEN', $4::jsonb)`,
                [
                  created.rows[0].id,
                  svc.workspace_id,
                  `Triggered by ${rule.label} rule`,
                  JSON.stringify(evidence),
                ],
              );
              opened += 1;
              await enqueueAutoIncidentNotifications(
                pool,
                {
                  workspaceId: svc.workspace_id,
                  projectId: svc.project_id,
                  environmentId: svc.environment_id,
                  incidentId: created.rows[0].id,
                  type: 'INCIDENT_CREATED',
                  severity: rule.severity,
                  title,
                  message: `Automatically detected by ${rule.label} rule for ${svc.name}.`,
                  dedupeKey: `incident:${created.rows[0].id}:created`,
                },
                logger,
              );
              await publishIncidentEvent(
                redis,
                {
                  eventId: crypto.randomUUID(),
                  type: 'incident.created',
                  occurredAt: now.toISOString(),
                  workspaceId: svc.workspace_id,
                  projectId: svc.project_id,
                  environmentId: svc.environment_id,
                  incidentId: created.rows[0].id,
                  serviceId: svc.id,
                  status: 'OPEN',
                  severity: rule.severity,
                  title,
                  ruleType,
                },
                logger,
              );
            }
          } else if (action === 'UPDATE_ACTIVE' && active) {
            const evidence = await collectEvidenceSnapshot(
              pool,
              svc.id,
              rule,
              obs.value,
              windowStart,
              windowEnd,
              obs.metricsSummary,
            );
            await pool.query(
              `UPDATE incidents SET trigger_value = $2, updated_at = NOW() WHERE id = $1`,
              [active.id, obs.value],
            );
            await pool.query(
              `INSERT INTO incident_timeline_events (
                 incident_id, workspace_id, actor_type, event_type, summary, metadata
               ) VALUES ($1, $2, 'SYSTEM', 'COMMENT_ADDED', $3, $4::jsonb)`,
              [
                active.id,
                svc.workspace_id,
                `Repeated breach observed (${obs.value} ${rule.unit})`,
                JSON.stringify(evidence),
              ],
            );
            updated += 1;
            await publishIncidentEvent(
              redis,
              {
                eventId: crypto.randomUUID(),
                type: 'incident.updated',
                occurredAt: now.toISOString(),
                workspaceId: svc.workspace_id,
                projectId: svc.project_id,
                environmentId: svc.environment_id,
                incidentId: active.id,
                serviceId: svc.id,
                status: active.status as IncidentRealtimeEvent['status'],
                severity: active.severity as IncidentRealtimeEvent['severity'],
                title: active.title,
                ruleType,
              },
              logger,
            );
          } else if (action === 'RESOLVE' && active) {
            const evidence = await collectEvidenceSnapshot(
              pool,
              svc.id,
              rule,
              obs.value,
              windowStart,
              windowEnd,
              obs.metricsSummary,
            );
            const upd = await pool.query<{ id: string }>(
              `UPDATE incidents
               SET status = 'RESOLVED', resolved_at = NOW(), updated_at = NOW(), version = version + 1,
                   resolution_summary = $2
               WHERE id = $1 AND status <> 'RESOLVED'
               RETURNING id`,
              [
                active.id,
                `Auto-resolved after ${rule.consecutiveRecoveryWindows} healthy window(s).`,
              ],
            );
            if (upd.rows[0]) {
              await pool.query(
                `INSERT INTO incident_timeline_events (
                   incident_id, workspace_id, actor_type, event_type, summary, from_status, to_status, metadata
                 ) VALUES ($1, $2, 'SYSTEM', 'RESOLVED_AUTO', $3, $4, 'RESOLVED', $5::jsonb)`,
                [
                  active.id,
                  svc.workspace_id,
                  `Auto-resolved after ${rule.consecutiveRecoveryWindows} healthy window(s)`,
                  active.status,
                  JSON.stringify(evidence),
                ],
              );
              resolved += 1;
              await enqueueAutoIncidentNotifications(
                pool,
                {
                  workspaceId: svc.workspace_id,
                  projectId: svc.project_id,
                  environmentId: svc.environment_id,
                  incidentId: active.id,
                  type: 'INCIDENT_RESOLVED',
                  severity: active.severity as IncidentRealtimeEvent['severity'],
                  title: `Resolved: ${active.title}`,
                  message: `Automatically resolved after ${rule.consecutiveRecoveryWindows} healthy window(s) for ${svc.name}.`,
                  dedupeKey: `incident:${active.id}:auto-resolved:${now.toISOString().slice(0, 16)}`,
                },
                logger,
              );
              await publishIncidentEvent(
                redis,
                {
                  eventId: crypto.randomUUID(),
                  type: 'incident.resolved',
                  occurredAt: now.toISOString(),
                  workspaceId: svc.workspace_id,
                  projectId: svc.project_id,
                  environmentId: svc.environment_id,
                  incidentId: active.id,
                  serviceId: svc.id,
                  status: 'RESOLVED',
                  severity: active.severity as IncidentRealtimeEvent['severity'],
                  title: active.title,
                  ruleType,
                },
                logger,
              );
            }
          }
        }
      }
    }
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Worker incident evaluation pass encountered a non-fatal error',
    );
  }

  return { checked, opened, updated, resolved };
}
