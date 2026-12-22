import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BarChart3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { metricsApi, type MetricsScope } from '@/features/metrics/api/metrics.api';

function fmt(val: number | null | undefined, suffix = ''): string {
  if (val === null || val === undefined) return '—';
  return `${val}${suffix}`;
}

export function ServiceMetricsSection({
  scope,
  serviceId,
}: {
  scope: MetricsScope;
  serviceId: string;
}) {
  const { user } = useAuth();
  const userId = user?.id ?? '';

  const metricsQuery = useQuery({
    queryKey: ['u', userId, 'svc-metrics-preview', scope, serviceId],
    queryFn: ({ signal }) =>
      metricsApi.getServiceMetrics(scope, serviceId, { range: '1h' }, signal),
    enabled: Boolean(userId && serviceId),
  });

  const summary = metricsQuery.data?.data.summary;
  const hasData = (summary?.intervalCount ?? 0) > 0;
  const allMetricsHref = `/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}/metrics?serviceId=${serviceId}&range=1h`;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <BarChart3 className="h-4 w-4 text-brand-mint" />
            Application performance metrics
          </CardTitle>
          <CardDescription>
            Real request throughput, latency percentiles, error rate, and process resources (last
            hour).
          </CardDescription>
        </div>
        <Link
          to={allMetricsHref}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-3 text-xs font-medium text-fg transition-colors hover:bg-elevated"
        >
          View all metrics
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </CardHeader>
      <CardContent>
        {metricsQuery.isLoading ? (
          <div className="h-16 animate-pulse rounded-md bg-elevated/50" />
        ) : !hasData ? (
          <div className="rounded-lg border border-dashed border-border-subtle px-4 py-5 text-center text-xs text-fg-muted">
            No application metrics reported yet. Generate a credential with{' '}
            <code className="font-mono text-fg-secondary">metrics:write</code> below and attach the
            Express metrics reporter.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-md border border-border-subtle bg-elevated/30 p-3">
              <div className="text-[11px] text-fg-muted">Throughput</div>
              <div className="mt-1 font-mono text-base font-semibold text-brand-mint">
                {fmt(summary?.requestsPerSecond, ' /s')}
              </div>
            </div>
            <div className="rounded-md border border-border-subtle bg-elevated/30 p-3">
              <div className="text-[11px] text-fg-muted">P95 latency</div>
              <div className="mt-1 font-mono text-base font-semibold text-status-warning">
                {fmt(summary?.p95LatencyMs, ' ms')}
              </div>
            </div>
            <div className="rounded-md border border-border-subtle bg-elevated/30 p-3">
              <div className="text-[11px] text-fg-muted">5xx error rate</div>
              <div className="mt-1 font-mono text-base font-semibold text-status-critical">
                {fmt(summary?.serverErrorRatePercent, '%')}
              </div>
            </div>
            <div className="rounded-md border border-border-subtle bg-elevated/30 p-3">
              <div className="text-[11px] text-fg-muted">Avg CPU (1-core)</div>
              <div className="mt-1 font-mono text-base font-semibold text-fg">
                {fmt(summary?.avgCpuPercent, '%')}
              </div>
            </div>
            <div className="rounded-md border border-border-subtle bg-elevated/30 p-3">
              <div className="text-[11px] text-fg-muted">Avg RSS</div>
              <div className="mt-1 font-mono text-base font-semibold text-fg">
                {summary?.avgMemoryRssBytes !== null && summary?.avgMemoryRssBytes !== undefined
                  ? `${(summary.avgMemoryRssBytes / (1024 * 1024)).toFixed(1)} MB`
                  : '—'}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
