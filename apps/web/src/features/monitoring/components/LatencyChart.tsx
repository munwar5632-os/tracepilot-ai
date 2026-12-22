import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cn } from '@/lib/utils';
import type { TimeSeriesBucketDto } from '@/features/monitoring/types/monitoring.types';

function formatTick(iso: string, range: string): string {
  const date = new Date(iso);
  if (range === '7d' || range === '30d') {
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  if (range === '5m' || range === '15m') {
    return date.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function LatencyChart({
  buckets,
  range,
  title = 'Response time',
  subtitle = 'Scheduled check latency (ms)',
}: {
  buckets: TimeSeriesBucketDto[];
  range: string;
  title?: string;
  subtitle?: string;
}) {
  const [showAvg, setShowAvg] = useState(true);
  const [showP95, setShowP95] = useState(true);

  const hasAnyData = useMemo(() => buckets.some((b) => b.totalChecks > 0), [buckets]);

  const chartData = useMemo(
    () =>
      buckets.map((b) => ({
        timestamp: b.timestamp,
        label: formatTick(b.timestamp, range),
        avg: b.averageLatencyMs,
        p95: b.p95LatencyMs,
        totalChecks: b.totalChecks,
      })),
    [buckets, range],
  );

  return (
    <div className="flex flex-col rounded-lg border border-border-subtle bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-fg">{title}</h3>
          <p className="text-xs text-fg-secondary">{subtitle}</p>
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            aria-pressed={showAvg}
            onClick={() => setShowAvg((v) => !v)}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-0.5 transition-colors',
              showAvg
                ? 'border-status-healthy/40 bg-status-healthy/10 text-fg'
                : 'border-border-subtle text-fg-muted',
            )}
          >
            <span className="h-2 w-2 rounded-full bg-[#22c55e]" aria-hidden="true" />
            Avg
          </button>
          <button
            type="button"
            aria-pressed={showP95}
            onClick={() => setShowP95((v) => !v)}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-0.5 transition-colors',
              showP95
                ? 'border-status-info/40 bg-status-info/10 text-fg'
                : 'border-border-subtle text-fg-muted',
            )}
          >
            <span className="h-2 w-2 rounded-full bg-[#38bdf8]" aria-hidden="true" />
            P95
          </button>
        </div>
      </div>

      {!hasAnyData ? (
        <div className="flex h-[220px] items-center justify-center rounded-md border border-dashed border-border-subtle bg-elevated/40 text-xs text-fg-muted">
          No scheduled check latency observations in this window yet.
        </div>
      ) : (
        <div className="h-[220px] w-full" aria-label={`${title} line chart`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="rgba(148,163,184,0.16)"
                vertical={false}
              />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                width={42}
                tickFormatter={(v) => `${v}ms`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--tp-bg-elevated, #111827)',
                  borderColor: 'var(--tp-border-strong, #334155)',
                  borderRadius: 8,
                  fontSize: 12,
                  color: 'var(--tp-text-primary, #f8fafc)',
                }}
                labelFormatter={(_label, payload) => {
                  const row = payload?.[0]?.payload as
                    { timestamp?: string; totalChecks?: number } | undefined;
                  if (!row?.timestamp) return '';
                  return `${new Date(row.timestamp).toLocaleString()} (${row.totalChecks ?? 0} checks)`;
                }}
                formatter={(value: unknown, name: string) => [
                  value === null || value === undefined ? 'No data' : `${value} ms`,
                  name === 'avg' ? 'Average' : 'P95',
                ]}
              />
              {showAvg ? (
                <Line
                  type="monotone"
                  dataKey="avg"
                  stroke="#22c55e"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#22c55e', strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ) : null}
              {showP95 ? (
                <Line
                  type="monotone"
                  dataKey="p95"
                  stroke="#38bdf8"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#38bdf8', strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ) : null}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
