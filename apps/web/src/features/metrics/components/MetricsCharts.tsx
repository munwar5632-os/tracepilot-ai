import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  MetricTimeRange,
  MetricTimeSeriesBucketDto,
} from '@/features/metrics/types/metrics.types';

function fmtTick(iso: string, range: MetricTimeRange): string {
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
  if (range === '7d') return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' });
}

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--tp-surface)',
  borderColor: 'var(--tp-border-strong)',
  borderRadius: 8,
  fontSize: 12,
  color: 'var(--tp-text-primary)',
};

const LABEL_STYLE = { color: 'var(--tp-text-secondary)', marginBottom: 4 };
const TICK_STYLE = { fill: 'var(--tp-text-secondary)', fontSize: 11 };

function ChartShell({
  title,
  subtitle,
  legend,
  hasData,
  loading,
  children,
}: {
  title: string;
  subtitle?: string;
  legend?: Array<{ label: string; color: string }>;
  hasData: boolean;
  loading?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0 pb-2 pt-4">
        <div>
          <CardTitle className="text-sm font-medium text-fg">{title}</CardTitle>
          {subtitle ? <p className="text-[11px] text-fg-muted">{subtitle}</p> : null}
        </div>
        {legend && legend.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-fg-secondary">
            {legend.map((l) => (
              <span key={l.label} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: l.color }} />
                {l.label}
              </span>
            ))}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="pb-4">
        {loading ? (
          <div className="animate-pulse rounded-md bg-elevated/60" style={{ height: 200 }} />
        ) : !hasData ? (
          <div
            className="flex items-center justify-center rounded-md border border-dashed border-border-subtle text-xs text-fg-muted"
            style={{ height: 200 }}
          >
            No telemetry reported in the selected time range.
          </div>
        ) : (
          <div className="w-full min-w-0" style={{ height: 200 }}>
            {children}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ThroughputChart({
  series,
  range,
  loading,
}: {
  series: MetricTimeSeriesBucketDto[];
  range: MetricTimeRange;
  loading?: boolean;
}) {
  const data = series.map((b) => ({
    label: fmtTick(b.timestamp, range),
    rps: b.requestsPerSecond,
  }));
  const hasData = series.some((b) => b.hasData);

  return (
    <ChartShell
      title="Request throughput"
      subtitle="Requests per second (req/s)"
      legend={[{ label: 'req/s', color: '#10b981' }]}
      hasData={hasData}
      loading={loading}
    >
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={TICK_STYLE}
            axisLine={{ stroke: 'var(--tp-border-subtle)' }}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis tick={TICK_STYLE} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={LABEL_STYLE} />
          <Line
            type="monotone"
            dataKey="rps"
            name="req/s"
            stroke="#10b981"
            strokeWidth={2.2}
            dot={{ r: 2.5, fill: '#10b981' }}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}

export function LatencyPercentilesChart({
  series,
  range,
  loading,
}: {
  series: MetricTimeSeriesBucketDto[];
  range: MetricTimeRange;
  loading?: boolean;
}) {
  const data = series.map((b) => ({
    label: fmtTick(b.timestamp, range),
    p50: b.p50LatencyMs,
    p95: b.p95LatencyMs,
    p99: b.p99LatencyMs,
  }));
  const hasData = series.some((b) => b.p50LatencyMs !== null || b.p95LatencyMs !== null);

  return (
    <ChartShell
      title="Latency distribution"
      subtitle="Mergeable histogram percentiles (ms)"
      legend={[
        { label: 'P50', color: '#38bdf8' },
        { label: 'P95', color: '#f59e0b' },
        { label: 'P99', color: '#ef4444' },
      ]}
      hasData={hasData}
      loading={loading}
    >
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={TICK_STYLE}
            axisLine={{ stroke: 'var(--tp-border-subtle)' }}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis tick={TICK_STYLE} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={LABEL_STYLE} />
          <Line
            type="monotone"
            dataKey="p50"
            name="P50 (ms)"
            stroke="#38bdf8"
            strokeWidth={2}
            dot={{ r: 2 }}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="p95"
            name="P95 (ms)"
            stroke="#f59e0b"
            strokeWidth={2}
            dot={{ r: 2 }}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="p99"
            name="P99 (ms)"
            stroke="#ef4444"
            strokeWidth={2}
            dot={{ r: 2 }}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}

export function ErrorRateChart({
  series,
  range,
  loading,
}: {
  series: MetricTimeSeriesBucketDto[];
  range: MetricTimeRange;
  loading?: boolean;
}) {
  const data = series.map((b) => ({
    label: fmtTick(b.timestamp, range),
    serverErrors: b.serverErrorRatePercent,
    clientErrors: b.clientErrorRatePercent,
  }));
  const hasData = series.some((b) => b.hasData);

  return (
    <ChartShell
      title="HTTP error rate"
      subtitle="Server (5xx) vs client (4xx) percentage"
      legend={[
        { label: '5xx server', color: '#ef4444' },
        { label: '4xx client', color: '#f59e0b' },
      ]}
      hasData={hasData}
      loading={loading}
    >
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={TICK_STYLE}
            axisLine={{ stroke: 'var(--tp-border-subtle)' }}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis tick={TICK_STYLE} axisLine={false} tickLine={false} unit="%" />
          <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={LABEL_STYLE} />
          <Line
            type="monotone"
            dataKey="serverErrors"
            name="5xx (%)"
            stroke="#ef4444"
            strokeWidth={2.2}
            dot={{ r: 2.5 }}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="clientErrors"
            name="4xx (%)"
            stroke="#f59e0b"
            strokeWidth={2}
            dot={{ r: 2 }}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}

export function StatusDistributionChart({
  series,
  range,
  loading,
}: {
  series: MetricTimeSeriesBucketDto[];
  range: MetricTimeRange;
  loading?: boolean;
}) {
  const data = series.map((b) => ({
    label: fmtTick(b.timestamp, range),
    s2xx: b.status2xx ?? 0,
    s3xx: b.status3xx ?? 0,
    s4xx: b.status4xx ?? 0,
    s5xx: b.status5xx ?? 0,
  }));
  const hasData = series.some((b) => (b.totalRequests ?? 0) > 0);

  return (
    <ChartShell
      title="HTTP status distribution"
      subtitle="Stacked counts by status class"
      legend={[
        { label: '2xx', color: '#10b981' },
        { label: '3xx', color: '#38bdf8' },
        { label: '4xx', color: '#f59e0b' },
        { label: '5xx', color: '#ef4444' },
      ]}
      hasData={hasData}
      loading={loading}
    >
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={TICK_STYLE}
            axisLine={{ stroke: 'var(--tp-border-subtle)' }}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis allowDecimals={false} tick={TICK_STYLE} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={LABEL_STYLE} />
          <Bar dataKey="s2xx" name="2xx" stackId="a" fill="#10b981" />
          <Bar dataKey="s3xx" name="3xx" stackId="a" fill="#38bdf8" />
          <Bar dataKey="s4xx" name="4xx" stackId="a" fill="#f59e0b" />
          <Bar dataKey="s5xx" name="5xx" stackId="a" fill="#ef4444" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}

export function CpuUsageChart({
  series,
  range,
  loading,
}: {
  series: MetricTimeSeriesBucketDto[];
  range: MetricTimeRange;
  loading?: boolean;
}) {
  const data = series.map((b) => ({
    label: fmtTick(b.timestamp, range),
    cpu: b.avgCpuPercent,
  }));
  const hasData = series.some((b) => b.avgCpuPercent !== null);

  return (
    <ChartShell
      title="Process CPU utilization"
      subtitle="Single-core equivalent (100% = 1 full core)"
      legend={[{ label: 'CPU %', color: '#a855f7' }]}
      hasData={hasData}
      loading={loading}
    >
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={TICK_STYLE}
            axisLine={{ stroke: 'var(--tp-border-subtle)' }}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis tick={TICK_STYLE} axisLine={false} tickLine={false} unit="%" />
          <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={LABEL_STYLE} />
          <Line
            type="monotone"
            dataKey="cpu"
            name="CPU (%)"
            stroke="#a855f7"
            strokeWidth={2.2}
            dot={{ r: 2.5 }}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}

function bytesToMb(val: number | null): number | null {
  if (val === null) return null;
  return Math.round((val / (1024 * 1024)) * 10) / 10;
}

export function MemoryUsageChart({
  series,
  range,
  loading,
}: {
  series: MetricTimeSeriesBucketDto[];
  range: MetricTimeRange;
  loading?: boolean;
}) {
  const data = series.map((b) => ({
    label: fmtTick(b.timestamp, range),
    rss: bytesToMb(b.avgMemoryRssBytes),
    heapUsed: bytesToMb(b.avgMemoryHeapUsedBytes),
    heapTotal: bytesToMb(b.avgMemoryHeapTotalBytes),
  }));
  const hasData = series.some((b) => b.avgMemoryRssBytes !== null);

  return (
    <ChartShell
      title="Process memory usage"
      subtitle="RSS, heap used, and heap total (MB)"
      legend={[
        { label: 'RSS', color: '#38bdf8' },
        { label: 'Heap total', color: '#a855f7' },
        { label: 'Heap used', color: '#10b981' },
      ]}
      hasData={hasData}
      loading={loading}
    >
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={TICK_STYLE}
            axisLine={{ stroke: 'var(--tp-border-subtle)' }}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis tick={TICK_STYLE} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={LABEL_STYLE} />
          <Line
            type="monotone"
            dataKey="rss"
            name="RSS (MB)"
            stroke="#38bdf8"
            strokeWidth={2.2}
            dot={{ r: 2 }}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="heapTotal"
            name="Heap total (MB)"
            stroke="#a855f7"
            strokeWidth={1.8}
            dot={{ r: 2 }}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="heapUsed"
            name="Heap used (MB)"
            stroke="#10b981"
            strokeWidth={2}
            dot={{ r: 2 }}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}
