import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { LogTimeRange, LogVolumeBucket } from '@/features/logs/types/log.types';

function formatTick(iso: string, range: LogTimeRange): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  if (range === '5m' || range === '15m') {
    return d.toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  if (range === '7d') {
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' });
}

export function LogVolumeChart({
  series,
  range,
  loading,
}: {
  series: LogVolumeBucket[];
  range: LogTimeRange;
  loading?: boolean;
}) {
  const totalLogs = series.reduce((acc, b) => acc + b.total, 0);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 pt-4">
        <CardTitle className="text-sm font-medium text-fg">Log volume by severity</CardTitle>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-fg-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: '#ef4444' }} />{' '}
            Error/Fatal
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: '#f59e0b' }} /> Warn
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: '#10b981' }} /> Info
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: '#38bdf8' }} />{' '}
            Debug/Trace
          </span>
        </div>
      </CardHeader>
      <CardContent className="pb-4">
        {loading ? (
          <div className="animate-pulse rounded-md bg-elevated/60" style={{ height: 160 }} />
        ) : totalLogs === 0 ? (
          <div
            className="flex items-center justify-center rounded-md border border-dashed border-border-subtle text-xs text-fg-muted"
            style={{ height: 160 }}
          >
            No log events in the selected time range.
          </div>
        ) : (
          <div className="w-full min-w-0" style={{ height: 160 }}>
            <ResponsiveContainer width="100%" height={160}>
              <BarChart
                data={series.map((b) => ({
                  ...b,
                  label: formatTick(b.bucket, range),
                  debugTrace: b.DEBUG + b.TRACE,
                  errorFatal: b.ERROR + b.FATAL,
                }))}
                margin={{ top: 6, right: 8, left: -20, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(148,163,184,0.14)"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'var(--tp-text-secondary)', fontSize: 11 }}
                  axisLine={{ stroke: 'var(--tp-border-subtle)' }}
                  tickLine={false}
                  minTickGap={24}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: 'var(--tp-text-secondary)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--tp-surface)',
                    borderColor: 'var(--tp-border-strong)',
                    borderRadius: 8,
                    fontSize: 12,
                    color: 'var(--tp-text-primary)',
                  }}
                  labelStyle={{ color: 'var(--tp-text-secondary)', marginBottom: 4 }}
                />
                <Bar dataKey="debugTrace" name="Debug/Trace" stackId="a" fill="#38bdf8" />
                <Bar dataKey="INFO" name="Info" stackId="a" fill="#10b981" />
                <Bar dataKey="WARN" name="Warn" stackId="a" fill="#f59e0b" />
                <Bar
                  dataKey="errorFatal"
                  name="Error/Fatal"
                  stackId="a"
                  fill="#ef4444"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
