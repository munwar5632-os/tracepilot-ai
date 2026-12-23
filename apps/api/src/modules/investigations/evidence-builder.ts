import crypto from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { aggregateMetricIntervals } from '../metrics/metrics-math.js';

export const EVIDENCE_CONTRACT_VERSION = 'v1.0.0';

export type EvidenceType =
  | 'TRIGGER'
  | 'METRIC'
  | 'HEALTH_CHECK'
  | 'LOG_ERROR'
  | 'LOG_WARN'
  | 'TIMELINE'
  | 'RECOVERY'
  | 'MISSING_DATA';

export interface EvidenceItem {
  id: string;
  type: EvidenceType;
  timestamp: string | null;
  source: string;
  content: string;
  unit?: string | null;
}

export interface IncidentEvidencePacket {
  contractVersion: string;
  incidentId: string;
  title: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'INVESTIGATING' | 'RESOLVED';
  source: 'USER' | 'SYSTEM';
  serviceName: string;
  environmentName: string;
  ruleType: string | null;
  thresholdValue: number | null;
  observedValue: number | null;
  unit: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  missingTelemetry: string[];
  items: EvidenceItem[];
}

const SECRET_RE =
  /\b(authorization|cookie|set-cookie|x-api-key|x-tracepilot-key|api[_-]?key|password|passwd|secret|token|jwt)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const DB_URL_RE = /\b(postgres(?:ql)?|mysql|mongodb|redis):\/\/[^\s"']+/gi;

export function sanitizeEvidenceText(input: string, maxLen = 400): string {
  const scrubbed = input
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(SECRET_RE, '$1$2[REDACTED]')
    .replace(DB_URL_RE, '$1://[REDACTED]');
  return scrubbed.length > maxLen ? `${scrubbed.slice(0, maxLen - 1)}…` : scrubbed;
}

export function computeEvidenceFingerprint(packet: IncidentEvidencePacket): string {
  const stable = {
    incidentId: packet.incidentId,
    ruleType: packet.ruleType,
    observedValue: packet.observedValue,
    windowStart: packet.windowStart,
    windowEnd: packet.windowEnd,
    items: packet.items.map((i) => ({ id: i.id, type: i.type, content: i.content })),
  };
  return crypto.createHash('sha256').update(JSON.stringify(stable)).digest('hex');
}

export async function buildIncidentEvidencePacket(
  prisma: PrismaClient,
  scope: { workspaceId: string; projectId: string; environmentId: string },
  incidentId: string,
): Promise<{ packet: IncidentEvidencePacket; fingerprint: string } | null> {
  const incident = await prisma.incident.findFirst({
    where: {
      id: incidentId,
      workspaceId: scope.workspaceId,
      projectId: scope.projectId,
      environmentId: scope.environmentId,
    },
    include: {
      timelineEvents: { orderBy: { createdAt: 'asc' }, take: 20 },
    },
  });
  if (!incident) return null;

  const [service, env] = await Promise.all([
    prisma.monitoredService.findFirst({
      where: { id: incident.serviceId },
      select: { name: true, currentStatus: true },
    }),
    prisma.environment.findFirst({
      where: { id: scope.environmentId },
      select: { name: true },
    }),
  ]);

  const items: EvidenceItem[] = [];
  let seq = 1;
  const push = (item: Omit<EvidenceItem, 'id'>) => {
    if (items.length >= 30) return;
    items.push({
      id: `E${String(seq++).padStart(3, '0')}`,
      ...item,
      source: sanitizeEvidenceText(item.source, 80),
      content: sanitizeEvidenceText(item.content, 500),
    });
  };

  const triggerMeta = incident.timelineEvents.find(
    (e) => e.eventType === 'CREATED_AUTO' && e.metadata && typeof e.metadata === 'object',
  )?.metadata as Record<string, unknown> | undefined;

  const windowStart = typeof triggerMeta?.windowStart === 'string' ? triggerMeta.windowStart : null;
  const windowEnd = typeof triggerMeta?.windowEnd === 'string' ? triggerMeta.windowEnd : null;
  const unit = typeof triggerMeta?.unit === 'string' ? triggerMeta.unit : null;

  // 1. Triggering observation (always E001)
  const triggerDetails = incident.description
    ? `${incident.title}: ${incident.description}`
    : `${incident.title} (observed ${incident.triggerValue ?? 'n/a'} vs threshold ${incident.thresholdValue ?? 'n/a'})`;
  push({
    type: 'TRIGGER',
    timestamp: incident.openedAt.toISOString(),
    source: incident.source === 'SYSTEM' ? 'incident-evaluator' : 'manual-report',
    content: triggerDetails,
    unit,
  });

  // 1b. Deterministic recorded duration calculated from timestamps (prevents count/duration confusion)
  if (incident.resolvedAt) {
    const durationSec = Math.max(
      0,
      Math.round((incident.resolvedAt.getTime() - incident.openedAt.getTime()) / 1000),
    );
    const durationText =
      durationSec >= 60
        ? `${durationSec}s (${(durationSec / 60).toFixed(1)} min)`
        : `${durationSec}s`;
    push({
      type: 'TIMELINE',
      timestamp: incident.resolvedAt.toISOString(),
      source: 'deterministic-duration',
      content: `Recorded incident duration: ${durationText} (opened ${incident.openedAt.toISOString()}, resolved ${incident.resolvedAt.toISOString()}). Note: underlying outage duration may differ from evaluation/recovery windows.`,
    });
  }

  const missingTelemetry: string[] = [];

  // 2. Recent scheduled health checks
  const checks = await prisma.healthCheck.findMany({
    where: {
      serviceId: incident.serviceId,
      completedAt: { lte: incident.resolvedAt ?? new Date() },
    },
    orderBy: { completedAt: 'desc' },
    take: 5,
    select: {
      outcome: true,
      httpStatusCode: true,
      latencyMs: true,
      failureCategory: true,
      completedAt: true,
    },
  });
  if (checks.length === 0) {
    missingTelemetry.push('Scheduled health checks');
  } else {
    for (const c of checks) {
      push({
        type: 'HEALTH_CHECK',
        timestamp: c.completedAt.toISOString(),
        source: 'health-check',
        content: `Health check ${c.outcome}${c.httpStatusCode ? ` HTTP ${c.httpStatusCode}` : ''}${c.failureCategory ? ` (${c.failureCategory})` : ''}${c.latencyMs !== null ? ` latency ${c.latencyMs}ms` : ''}`,
      });
    }
  }

  // 3. Metrics summary in incident window (with explicit overflow indicators!)
  const metStart = windowStart
    ? new Date(windowStart)
    : new Date(incident.openedAt.getTime() - 10 * 60_000);
  const metEnd = windowEnd ? new Date(windowEnd) : new Date(incident.openedAt.getTime() + 60_000);
  const intervals = await prisma.serviceMetricInterval.findMany({
    where: {
      serviceId: incident.serviceId,
      intervalEnd: { gt: metStart, lte: metEnd },
    },
    orderBy: { intervalEnd: 'desc' },
    take: 20,
  });
  if (intervals.length === 0) {
    missingTelemetry.push('Application metrics in evaluation window');
  } else {
    const agg = aggregateMetricIntervals(intervals);
    const p95Text =
      agg.p95LatencyMs === null
        ? 'n/a'
        : agg.p95Overflow
          ? `>${agg.p95LatencyMs}ms`
          : `${agg.p95LatencyMs}ms`;
    const p99Text =
      agg.p99LatencyMs === null
        ? 'n/a'
        : agg.p99Overflow
          ? `>${agg.p99LatencyMs}ms`
          : `${agg.p99LatencyMs}ms`;
    push({
      type: 'METRIC',
      timestamp: metEnd.toISOString(),
      source: 'metrics-aggregator',
      content: `Requests: ${agg.totalRequests}, RPS: ${agg.requestsPerSecond ?? 'n/a'}, HTTP 5xx: ${agg.serverErrorRatePercent ?? 'n/a'}%, HTTP 4xx: ${agg.clientErrorRatePercent ?? 'n/a'}%, P50: ${agg.p50LatencyMs ?? 'n/a'}ms, P95: ${p95Text}, P99: ${p99Text}, CPU: ${agg.avgCpuPercent ?? 'n/a'}%, RSS: ${agg.avgMemoryRssBytes !== null ? `${Math.round(agg.avgMemoryRssBytes / (1024 * 1024))}MB` : 'n/a'}`,
    });
  }

  // 4. Related ERROR/WARN logs (bounded & sanitized)
  const logs = await prisma.logEntry.findMany({
    where: {
      serviceId: incident.serviceId,
      level: { in: ['ERROR', 'FATAL', 'WARN'] },
      timestamp: { gt: new Date(metStart.getTime() - 2 * 60_000), lte: metEnd },
    },
    orderBy: { timestamp: 'desc' },
    take: 8,
    select: {
      timestamp: true,
      level: true,
      message: true,
      requestId: true,
      traceId: true,
    },
  });
  if (logs.length === 0) {
    missingTelemetry.push('ERROR/WARN structured logs in window');
  } else {
    for (const l of logs) {
      push({
        type: l.level === 'WARN' ? 'LOG_WARN' : 'LOG_ERROR',
        timestamp: l.timestamp.toISOString(),
        source: 'structured-log',
        content: `[${l.level}] ${l.message}${l.requestId ? ` (req: ${l.requestId})` : ''}${l.traceId ? ` (trace: ${l.traceId})` : ''}`,
      });
    }
  }

  // 5. Relevant timeline state changes / recovery
  for (const ev of incident.timelineEvents.slice(-5)) {
    if (ev.eventType === 'CREATED_AUTO') continue;
    push({
      type: ev.eventType === 'RESOLVED_AUTO' ? 'RECOVERY' : 'TIMELINE',
      timestamp: ev.createdAt.toISOString(),
      source: ev.actorType === 'SYSTEM' ? 'system-timeline' : 'user-timeline',
      content: ev.comment ? `${ev.summary} — ${ev.comment}` : ev.summary,
    });
  }

  const packet: IncidentEvidencePacket = {
    contractVersion: EVIDENCE_CONTRACT_VERSION,
    incidentId: incident.id,
    title: sanitizeEvidenceText(incident.title, 180),
    severity: incident.severity,
    status: incident.status,
    source: incident.source,
    serviceName: sanitizeEvidenceText(service?.name ?? 'Unknown service', 120),
    environmentName: sanitizeEvidenceText(env?.name ?? 'unknown', 80),
    ruleType: incident.ruleType,
    thresholdValue: incident.thresholdValue,
    observedValue: incident.triggerValue,
    unit,
    windowStart,
    windowEnd,
    missingTelemetry,
    items,
  };

  return { packet, fingerprint: computeEvidenceFingerprint(packet) };
}
