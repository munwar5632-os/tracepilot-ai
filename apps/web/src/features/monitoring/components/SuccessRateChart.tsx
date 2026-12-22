import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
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

export function SuccessRateChart({
  buckets,
  range,
  title = 'Scheduled checks',
  subtitle = 'Passed vs failed scheduled checks per bucket',
}: {
  buckets: TimeSeriesBucketDto[];
  range: string;
  title?: string;
  subtitle?: string;
}) {
  const hasAnyData = useMemo(() => buckets.some((b) => b.totalChecks > 0), [buckets]);

  const chartData = useMemo(
    () =>
      buckets.map((b) => ({
        timestamp: b.timestamp,
        label: formatTick(b.timestamp, range),
        successful: b.successfulChecks,
        failed: b.failedChecks,
        successPercentage: b.successPercentage,
        total: b.totalChecks,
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
        <div className="flex items-center gap-3 text-xs text-fg-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-[#22c55e]" aria-hidden="true" />
            Passed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-[#ef4444]" aria-hidden="true" />
            Failed
          </span>
        </div>
      </div>

      {!hasAnyData ? (
        <div className="flex h-[220px] items-center justify-center rounded-md border border-dashed border-border-subtle bg-elevated/40 text-xs text-fg-muted">
          No scheduled check observations in this window yet.
        </div>
      ) : (
        <div className="h-[220px] w-full" aria-label={`${title} bar chart`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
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
                width={32}
                allowDecimals={false}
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
                    | { timestamp?: string; successPercentage?: number | null; total?: number }
                    | undefined;
                  if (!row?.timestamp) return '';
                  const pct =
                    row.successPercentage !== null && row.successPercentage !== undefined
                      ? `${row.successPercentage}% success · ${row.total ?? 0} observed`
                      : 'No observations (missing data)';
                  return `${new Date(row.timestamp).toLocaleString()} · ${pct}`;
                }}
              />
              <Bar
                dataKey="successful"
                stackId="checks"
                fill="#22c55e"
                radius={[0, 0, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="failed"
                stackId="checks"
                fill="#ef4444"
                radius={[2, 2, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
