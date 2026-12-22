import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpDown, BarChart3, Pause, Play, RefreshCw, ScrollText } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { metricsApi } from '@/features/metrics/api/metrics.api';
import {
  CpuUsageChart,
  ErrorRateChart,
  LatencyPercentilesChart,
  MemoryUsageChart,
  StatusDistributionChart,
  ThroughputChart,
} from '@/features/metrics/components/MetricsCharts';
import type {
  MetricTimeRange,
  ServiceMetricComparisonDto,
} from '@/features/metrics/types/metrics.types';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { monitoringSocket } from '@/lib/realtime/socket-client';
import { cn } from '@/lib/utils';

const TIME_RANGES: Array<{ value: MetricTimeRange; label: string }> = [
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '1h', label: '1h' },
  { value: '6h', label: '6h' },
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
];

type SortField =
  | 'totalRequests'
  | 'requestsPerSecond'
  | 'p95LatencyMs'
  | 'serverErrorRatePercent'
  | 'avgCpuPercent';

function fmtNum(v: number | null | undefined, suffix = ''): string {
  if (v === null || v === undefined) return '—';
  return `${v}${suffix}`;
}

function fmtMb(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function MetricsDashboardPage() {
  const { workspaceId = '', projectId = '', environmentId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const { activeProject, activeEnvironment } = useWorkspaceContext();
  const queryClient = useQueryClient();

  const scope = useMemo(
    () => ({ workspaceId, projectId, environmentId }),
    [workspaceId, projectId, environmentId],
  );

  const [range, setRange] = useState<MetricTimeRange>(
    (searchParams.get('range') as MetricTimeRange) || '15m',
  );
  const from = range === 'custom' ? (searchParams.get('from') ?? undefined) : undefined;
  const to = range === 'custom' ? (searchParams.get('to') ?? undefined) : undefined;
  const [serviceId, setServiceId] = useState<string | undefined>(
    searchParams.get('serviceId') || undefined,
  );
  const [instanceId, setInstanceId] = useState<string | undefined>(undefined);
  const [isPaused, setIsPaused] = useState(range === 'custom');
  const [connState, setConnState] = useState(() => monitoringSocket.getState());
  const [sortField, setSortField] = useState<SortField>('totalRequests');
  const [sortDesc, setSortDesc] = useState(true);
  const pausedRef = useRef(isPaused);
  const invalidateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  pausedRef.current = isPaused;

  const queryKey = [
    'u',
    userId,
    'metrics-overview',
    scope,
    range,
    from,
    to,
    serviceId ?? 'all',
    instanceId ?? 'all',
  ] as const;

  const overviewQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      metricsApi.getOverview(scope, { range, from, to, serviceId, instanceId }, signal),
    enabled: Boolean(userId && workspaceId && projectId && environmentId),
  });

  // Authorized realtime invalidation (debounced to prevent refetch storms).
  useEffect(() => {
    if (!workspaceId || !projectId || !environmentId) return;
    const offState = monitoringSocket.onStateChange((state) => {
      setConnState(state);
      if (state === 'live' && !pausedRef.current) {
        void queryClient.invalidateQueries({ queryKey: ['u', userId, 'metrics-overview', scope] });
      }
    });
    const unsub = monitoringSocket.subscribeMetrics({
      workspaceId,
      projectId,
      environmentId,
      ...(serviceId ? { serviceId } : {}),
    });
    const offMetric = monitoringSocket.onMetricEvent(() => {
      if (pausedRef.current) return;
      if (invalidateTimerRef.current) return;
      invalidateTimerRef.current = setTimeout(() => {
        invalidateTimerRef.current = null;
        void queryClient.invalidateQueries({ queryKey: ['u', userId, 'metrics-overview', scope] });
      }, 1000);
    });
    return () => {
      offState();
      offMetric();
      unsub();
      if (invalidateTimerRef.current) {
        clearTimeout(invalidateTimerRef.current);
        invalidateTimerRef.current = null;
      }
    };
  }, [workspaceId, projectId, environmentId, serviceId, userId, scope, queryClient]);

  const data = overviewQuery.data?.data;
  const summary = data?.summary;
  const series = data?.series ?? [];
  const comparison = useMemo(() => data?.comparison ?? [], [data?.comparison]);
  const instances = data?.instances ?? [];
  const hasAnyTelemetry = (summary?.intervalCount ?? 0) > 0;

  const sortedComparison = useMemo(() => {
    const list = [...comparison];
    list.sort((a: ServiceMetricComparisonDto, b: ServiceMetricComparisonDto) => {
      const av = a[sortField] ?? -1;
      const bv = b[sortField] ?? -1;
      return sortDesc ? bv - av : av - bv;
    });
    return list;
  }, [comparison, sortField, sortDesc]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortDesc((d) => !d);
    else {
      setSortField(field);
      setSortDesc(true);
    }
  };

  const logParams = new URLSearchParams({ range });
  if (serviceId) logParams.set('serviceId', serviceId);
  if (from && to) {
    logParams.set('from', from);
    logParams.set('to', to);
  }
  const logsHref = `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/logs?${logParams}`;

  return (
    <div className="space-y-4">
      {range === 'custom' && (
        <p className="text-xs text-fg-secondary">
          Historical evidence window: {from} to {to}
        </p>
      )}
      <PageHeader
        title="Metrics"
        description={
          activeProject && activeEnvironment
            ? `${activeProject.name} · ${activeEnvironment.name}`
            : 'Application throughput, latency percentiles, error rates, and resource utilization.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={isPaused ? 'warning' : connState === 'live' ? 'mint' : 'neutral'}
              className="h-8 gap-1.5 px-2.5 text-xs"
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  isPaused
                    ? 'bg-status-warning'
                    : connState === 'live'
                      ? 'bg-brand-mint animate-pulse'
                      : 'bg-fg-muted',
                )}
              />
              {isPaused ? 'Paused' : connState === 'live' ? 'Live' : 'Connecting'}
            </Badge>

            <Select
              value={serviceId ?? 'ALL'}
              onValueChange={(v) => {
                setServiceId(v === 'ALL' ? undefined : v);
                setInstanceId(undefined);
              }}
            >
              <SelectTrigger className="h-8 w-[165px] text-xs" aria-label="Filter by service">
                <SelectValue placeholder="All services" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All services</SelectItem>
                {comparison.map((s) => (
                  <SelectItem key={s.serviceId} value={s.serviceId}>
                    {s.serviceName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {instances.length > 0 ? (
              <Select
                value={instanceId ?? 'ALL'}
                onValueChange={(v) => setInstanceId(v === 'ALL' ? undefined : v)}
              >
                <SelectTrigger
                  className="h-8 w-[160px] font-mono text-[11px]"
                  aria-label="Filter by instance"
                >
                  <SelectValue placeholder="All instances" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All instances</SelectItem>
                  {instances.map((inst) => (
                    <SelectItem
                      key={`${inst.serviceId}-${inst.instanceId}`}
                      value={inst.instanceId}
                    >
                      {inst.instanceId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            <div className="inline-flex rounded-md border border-border-subtle bg-surface p-0.5">
              {TIME_RANGES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => setRange(r.value)}
                  className={cn(
                    'rounded px-2 py-1 text-xs font-medium transition-colors',
                    range === r.value
                      ? 'bg-brand-mint/15 text-brand-mint'
                      : 'text-fg-secondary hover:text-fg',
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <Link
              to={logsHref}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-2.5 text-xs font-medium text-fg hover:bg-elevated"
            >
              <ScrollText className="h-3.5 w-3.5" />
              Related logs
            </Link>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5"
              onClick={() => {
                const next = !isPaused;
                setIsPaused(next);
                if (!next) void overviewQuery.refetch();
              }}
            >
              {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {isPaused ? 'Resume' : 'Pause'}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5"
              onClick={() => void overviewQuery.refetch()}
              disabled={overviewQuery.isFetching}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', overviewQuery.isFetching && 'animate-spin')}
              />
              Refresh
            </Button>
          </div>
        }
      />

      {/* 6 Compact Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-fg-muted">Throughput</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-brand-mint">
              {fmtNum(summary?.requestsPerSecond, ' req/s')}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-fg-muted">Total requests</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-fg">
              {hasAnyTelemetry ? summary?.totalRequests : '—'}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-fg-muted">Server error rate</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-status-critical">
              {fmtNum(summary?.serverErrorRatePercent, '%')}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-fg-muted">Avg latency</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-fg">
              {fmtNum(summary?.averageLatencyMs, ' ms')}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-fg-muted">P95 latency</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-status-warning">
              {fmtNum(summary?.p95LatencyMs, ' ms')}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-fg-muted">P99 latency</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-status-critical">
              {fmtNum(summary?.p99LatencyMs, ' ms')}
            </div>
          </CardContent>
        </Card>
      </div>

      {overviewQuery.isError ? (
        <ErrorState
          title="Unable to load application metrics"
          description={getDomainErrorMessage(overviewQuery.error)}
          onRetry={() => void overviewQuery.refetch()}
        />
      ) : !overviewQuery.isLoading && !hasAnyTelemetry ? (
        <EmptyState
          icon={BarChart3}
          title="No application metrics reported yet"
          description="Generate an ingestion credential with the metrics:write scope and attach the Express metrics reporter to start collecting real throughput, latency, CPU, and memory telemetry."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ThroughputChart series={series} range={range} loading={overviewQuery.isLoading} />
            <LatencyPercentilesChart
              series={series}
              range={range}
              loading={overviewQuery.isLoading}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ErrorRateChart series={series} range={range} loading={overviewQuery.isLoading} />
            <StatusDistributionChart
              series={series}
              range={range}
              loading={overviewQuery.isLoading}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <CpuUsageChart series={series} range={range} loading={overviewQuery.isLoading} />
            <MemoryUsageChart series={series} range={range} loading={overviewQuery.isLoading} />
          </div>
        </>
      )}

      {/* Service Performance Comparison Table */}
      <Card>
        <CardHeader className="pb-2 pt-4">
          <CardTitle className="text-sm font-medium text-fg">
            Service performance comparison
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-y border-border-subtle text-[11px] uppercase tracking-wider text-fg-muted">
                  <th className="px-4 py-2.5 font-medium">Service</th>
                  {(
                    [
                      ['totalRequests', 'Requests'],
                      ['requestsPerSecond', 'RPS'],
                      ['p95LatencyMs', 'P95 Latency'],
                      ['serverErrorRatePercent', '5xx Rate'],
                      ['avgCpuPercent', 'CPU'],
                    ] as Array<[SortField, string]>
                  ).map(([field, label]) => (
                    <th key={field} className="px-3 py-2.5 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort(field)}
                        className="inline-flex items-center gap-1 hover:text-fg"
                      >
                        {label}
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-right font-medium">Avg RSS</th>
                  <th className="px-4 py-2.5 text-right font-medium">Last reported</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle/70">
                {sortedComparison.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-6 text-center text-fg-muted">
                      No monitored services registered in this environment.
                    </td>
                  </tr>
                ) : (
                  sortedComparison.map((row) => (
                    <tr key={row.serviceId} className="transition-colors hover:bg-elevated/40">
                      <td className="px-4 py-2.5">
                        <Link
                          to={`/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/services/${row.serviceId}`}
                          className="font-medium text-fg hover:text-brand-mint"
                        >
                          {row.serviceName}
                        </Link>
                        {!row.hasMetrics ? (
                          <span className="ml-2 text-[11px] text-fg-muted">Not instrumented</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-fg-secondary">
                        {row.hasMetrics ? row.totalRequests : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-fg-secondary">
                        {fmtNum(row.requestsPerSecond, ' /s')}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-fg-secondary">
                        {fmtNum(row.p95LatencyMs, ' ms')}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-fg-secondary">
                        {fmtNum(row.serverErrorRatePercent, '%')}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-fg-secondary">
                        {fmtNum(row.avgCpuPercent, '%')}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-fg-secondary">
                        {fmtMb(row.avgMemoryRssBytes)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[11px] text-fg-muted">
                        {row.lastReportedAt
                          ? new Date(row.lastReportedAt).toLocaleTimeString([], { hour12: false })
                          : 'No data'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
