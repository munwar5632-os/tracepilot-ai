import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useMonitoringSubscription } from '@/hooks/useMonitoringSubscription';
import { monitoringApi } from '@/features/monitoring/api/monitoring.api';
import { LatencyChart } from '@/features/monitoring/components/LatencyChart';
import { LiveConnectionStatus } from '@/features/monitoring/components/LiveConnectionStatus';
import { ServiceStatusBadge } from '@/features/monitoring/components/ServiceStatusBadge';
import { SuccessRateChart } from '@/features/monitoring/components/SuccessRateChart';
import { TimeRangeSelector } from '@/features/monitoring/components/TimeRangeSelector';
import type { StatsRange } from '@/features/monitoring/types/monitoring.types';
import { servicesApi, type ServiceScope } from '@/features/services/api/services.api';
import { CreateServiceDialog } from '@/features/services/components/CreateServiceDialog';
import type { MonitoredServiceDto } from '@/features/services/types/service.types';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useRealtimeConnection } from '@/hooks/useRealtimeConnection';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { PERMISSIONS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import type { ServiceStatus } from '@/lib/realtime/socket.types';
import { formatDateTime } from '@/lib/utils/format';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui-store';

export default function MonitoringDashboardPage() {
  const { workspaceId = '', projectId = '', environmentId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? '';
  const { activeProject, activeEnvironment, can } = useWorkspaceContext();
  const pushToast = useUiStore((s) => s.pushToast);
  const connectionState = useRealtimeConnection();

  const [range, setRange] = useState<StatsRange>('15m');
  const [statusFilter, setStatusFilter] = useState<ServiceStatus | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [createOpen, setCreateOpen] = useState(false);

  const scope: ServiceScope = { workspaceId, projectId, environmentId };
  const canCreate = can(PERMISSIONS.SERVICE_CREATE);
  const canCheck = can(PERMISSIONS.SERVICE_CHECK);
  const canPause = can(PERMISSIONS.SERVICE_PAUSE);
  const canResume = can(PERMISSIONS.SERVICE_RESUME);
  const currentCursor = cursorStack[cursorStack.length - 1] ?? null;

  useEffect(() => {
    setCursorStack([null]);
  }, [workspaceId, projectId, environmentId, statusFilter, debouncedSearch]);

  useMonitoringSubscription(
    workspaceId && projectId && environmentId ? { workspaceId, projectId, environmentId } : null,
  );

  // Bounded polling fallback ONLY when real-time Socket.IO is unavailable.
  const pollInterval = connectionState === 'live' ? false : 15_000;
  const enabled = Boolean(userId && isVerified && workspaceId && projectId && environmentId);

  const overviewQuery = useQuery({
    queryKey: queryKeys.workspaces.monitoringOverview(
      userId,
      workspaceId,
      projectId,
      environmentId,
      range,
    ),
    queryFn: ({ signal }) => monitoringApi.getEnvironmentOverview(scope, range, signal),
    enabled,
    refetchInterval: pollInterval,
  });

  const tsQuery = useQuery({
    queryKey: queryKeys.workspaces.monitoringTimeSeries(
      userId,
      workspaceId,
      projectId,
      environmentId,
      range,
    ),
    queryFn: ({ signal }) =>
      monitoringApi.getEnvironmentTimeSeries(scope, range, undefined, signal),
    enabled,
    refetchInterval: pollInterval,
  });

  const servicesQuery = useQuery({
    queryKey: queryKeys.workspaces.serviceList(userId, workspaceId, projectId, environmentId, {
      limit: 20,
      cursor: currentCursor,
      status: statusFilter === 'ALL' ? undefined : statusFilter,
      search: debouncedSearch || undefined,
    }),
    queryFn: ({ signal }) =>
      servicesApi.list(scope, {
        limit: 20,
        cursor: currentCursor,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        search: debouncedSearch || undefined,
        signal,
      }),
    enabled,
    refetchInterval: pollInterval,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({
      queryKey: [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
      ],
    });
  };

  const checkNowMutation = useMutation({
    mutationFn: (serviceId: string) => servicesApi.checkNow(scope, serviceId),
    onSuccess: (res) => {
      invalidateAll();
      pushToast({
        variant: res.data.check.outcome === 'SUCCESS' ? 'success' : 'warning',
        title: `${res.data.service.name}: ${res.data.check.outcome}`,
        description: `${res.data.check.latencyMs} ms${res.data.check.httpStatusCode ? ` · HTTP ${res.data.check.httpStatusCode}` : ''}`,
      });
    },
    onError: (err) => {
      pushToast({
        variant: 'error',
        title: 'Check failed',
        description: getDomainErrorMessage(err),
      });
    },
  });

  const togglePauseMutation = useMutation({
    mutationFn: (svc: MonitoredServiceDto) =>
      svc.isEnabled ? servicesApi.pause(scope, svc.id) : servicesApi.resume(scope, svc.id),
    onSuccess: (res) => {
      invalidateAll();
      pushToast({
        variant: 'success',
        title: res.data.service.isEnabled ? 'Monitoring resumed' : 'Monitoring paused',
      });
    },
    onError: (err) => {
      pushToast({
        variant: 'error',
        title: 'Action failed',
        description: getDomainErrorMessage(err),
      });
    },
  });

  const overview = overviewQuery.data?.data.overview;
  const counts = overview?.counts ?? {
    total: 0,
    healthy: 0,
    degraded: 0,
    down: 0,
    paused: 0,
    unknown: 0,
  };
  const services = servicesQuery.data?.data ?? [];
  const pagination = servicesQuery.data?.pagination;
  const buckets = tsQuery.data?.data.timeseries.buckets ?? [];

  const summaryCards: Array<{
    key: ServiceStatus | 'ALL';
    label: string;
    value: number;
    icon: typeof Server;
    accent: string;
  }> = [
    {
      key: 'ALL',
      label: 'Monitored services',
      value: counts.total,
      icon: Server,
      accent: 'text-fg',
    },
    {
      key: 'HEALTHY',
      label: 'Healthy',
      value: counts.healthy,
      icon: CheckCircle2,
      accent: 'text-status-healthy',
    },
    {
      key: 'DEGRADED',
      label: 'Degraded',
      value: counts.degraded,
      icon: AlertTriangle,
      accent: 'text-status-warning',
    },
    {
      key: 'DOWN',
      label: 'Down',
      value: counts.down,
      icon: XCircle,
      accent: 'text-status-critical',
    },
  ];

  const hasInitialError = overviewQuery.isError && !overviewQuery.data;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Monitoring overview"
        description={
          activeProject && activeEnvironment
            ? `${activeProject.name} · ${activeEnvironment.name} environment`
            : 'Environment service health and latency analytics'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <LiveConnectionStatus state={connectionState} />
            <TimeRangeSelector value={range} onChange={setRange} />
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5"
              onClick={invalidateAll}
              aria-label="Refresh monitoring data"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            {canCreate ? (
              <Button size="sm" className="h-8 gap-1.5" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add service
              </Button>
            ) : null}
          </div>
        }
      />

      {hasInitialError ? (
        <ErrorState
          title="Could not load monitoring data"
          description={getDomainErrorMessage(overviewQuery.error)}
          onRetry={() => void overviewQuery.refetch()}
        />
      ) : overviewQuery.isLoading ? (
        <LoadingState label="Loading monitoring overview…" rows={4} />
      ) : (
        <>
          {/* Summary KPI cards (2-column on mobile, 4-column on desktop) */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {summaryCards.map((card) => {
              const Icon = card.icon;
              const active = statusFilter === card.key;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => setStatusFilter(active && card.key !== 'ALL' ? 'ALL' : card.key)}
                  aria-pressed={active}
                  className={cn(
                    'flex cursor-pointer flex-col rounded-lg border bg-surface p-3.5 text-left transition-colors duration-150 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint',
                    active ? 'border-brand-mint/60 bg-brand-mint/5' : 'border-border-subtle',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-fg-secondary">{card.label}</span>
                    <Icon className={cn('h-4 w-4 shrink-0', card.accent)} aria-hidden="true" />
                  </div>
                  <div className={cn('mt-2 text-2xl font-semibold tabular-nums', card.accent)}>
                    {card.value}
                  </div>
                </button>
              );
            })}
          </div>

          {(counts.paused > 0 || counts.unknown > 0) && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-fg-secondary">
              {counts.paused > 0 ? (
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'PAUSED' ? 'ALL' : 'PAUSED')}
                  className="cursor-pointer rounded border border-border-subtle bg-surface px-2.5 py-1 hover:border-border-strong"
                >
                  Paused: <span className="font-medium text-fg">{counts.paused}</span>
                </button>
              ) : null}
              {counts.unknown > 0 ? (
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'UNKNOWN' ? 'ALL' : 'UNKNOWN')}
                  className="cursor-pointer rounded border border-border-subtle bg-surface px-2.5 py-1 hover:border-border-strong"
                >
                  Unknown: <span className="font-medium text-fg">{counts.unknown}</span>
                </button>
              ) : null}
              {overview?.scheduledSuccessPercentage !== null &&
              overview?.scheduledSuccessPercentage !== undefined ? (
                <span className="ml-auto tabular-nums">
                  Environment scheduled success:{' '}
                  <span className="font-medium text-fg">
                    {overview.scheduledSuccessPercentage}%
                  </span>{' '}
                  {overview.p95LatencyMs !== null ? (
                    <>
                      · P95 <span className="font-medium text-fg">{overview.p95LatencyMs} ms</span>
                    </>
                  ) : null}
                </span>
              ) : null}
            </div>
          )}

          {counts.total === 0 ? (
            <Card className="p-8">
              <EmptyState
                title="Connect your first service"
                description={
                  canCreate
                    ? 'Register an approved health endpoint to start monitoring response times and availability.'
                    : 'No services have been registered in this environment yet.'
                }
                action={
                  canCreate ? (
                    <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add service
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <>
              {/* Interactive Charts */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                <div className="xl:col-span-7">
                  <LatencyChart
                    buckets={buckets}
                    range={range}
                    subtitle={`Environment scheduled check latency (${range})`}
                  />
                </div>
                <div className="xl:col-span-5">
                  <SuccessRateChart
                    buckets={buckets}
                    range={range}
                    subtitle={`Passed vs failed scheduled checks (${range})`}
                  />
                </div>
              </div>

              {/* Service Health Table */}
              <Card className="p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-fg">Services</h2>
                  <div className="flex items-center gap-2">
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter services…"
                      aria-label="Filter monitored services"
                      className="h-8 w-44 text-xs sm:w-56"
                    />
                    {statusFilter !== 'ALL' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => setStatusFilter('ALL')}
                      >
                        Clear filter
                      </Button>
                    ) : null}
                  </div>
                </div>

                {services.length === 0 ? (
                  <p className="py-8 text-center text-xs text-fg-muted">
                    No services match the current filter.
                  </p>
                ) : (
                  <>
                    {/* Desktop table */}
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-border-subtle text-fg-secondary">
                          <tr>
                            <th className="py-2 pr-3 font-medium">Service</th>
                            <th className="px-3 py-2 font-medium">Status</th>
                            <th className="px-3 py-2 font-medium">Interval</th>
                            <th className="px-3 py-2 font-medium">Latency</th>
                            <th className="px-3 py-2 font-medium">Last checked</th>
                            <th className="py-2 pl-3 text-right font-medium">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-subtle">
                          {services.map((svc) => {
                            const detailUrl = `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/services/${svc.id}`;
                            return (
                              <tr key={svc.id} className="hover:bg-elevated/40">
                                <td className="py-2.5 pr-3">
                                  <Link
                                    to={detailUrl}
                                    className="font-medium text-fg hover:text-brand-mint hover:underline"
                                  >
                                    {svc.name}
                                  </Link>
                                  <div className="truncate font-mono text-[11px] text-fg-muted">
                                    {svc.httpMethod} {svc.targetUrl}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5">
                                  <ServiceStatusBadge status={svc.currentStatus} />
                                </td>
                                <td className="px-3 py-2.5 tabular-nums text-fg-secondary">
                                  {svc.checkIntervalSeconds}s
                                </td>
                                <td className="px-3 py-2.5 font-mono text-fg">
                                  {svc.lastLatencyMs !== null ? `${svc.lastLatencyMs} ms` : '—'}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5 text-fg-secondary">
                                  {svc.lastCheckedAt ? formatDateTime(svc.lastCheckedAt) : 'Never'}
                                </td>
                                <td className="py-2.5 pl-3 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    {canCheck && svc.isEnabled ? (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 gap-1 px-2 text-xs"
                                        disabled={checkNowMutation.isPending}
                                        onClick={() => checkNowMutation.mutate(svc.id)}
                                        aria-label={`Run manual check for ${svc.name}`}
                                      >
                                        <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                                        Check
                                      </Button>
                                    ) : null}
                                    {(svc.isEnabled ? canPause : canResume) ? (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 px-2"
                                        disabled={togglePauseMutation.isPending}
                                        onClick={() => togglePauseMutation.mutate(svc)}
                                        aria-label={
                                          svc.isEnabled ? `Pause ${svc.name}` : `Resume ${svc.name}`
                                        }
                                      >
                                        {svc.isEnabled ? (
                                          <Pause className="h-3.5 w-3.5" />
                                        ) : (
                                          <Play className="h-3.5 w-3.5" />
                                        )}
                                      </Button>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile cards */}
                    <div className="space-y-2.5 md:hidden">
                      {services.map((svc) => {
                        const detailUrl = `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/services/${svc.id}`;
                        return (
                          <div
                            key={svc.id}
                            className="rounded-md border border-border-subtle bg-elevated/30 p-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <Link
                                to={detailUrl}
                                className="min-w-0 truncate text-sm font-medium text-fg hover:text-brand-mint"
                              >
                                {svc.name}
                              </Link>
                              <ServiceStatusBadge status={svc.currentStatus} />
                            </div>
                            <div className="mt-1 truncate font-mono text-[11px] text-fg-muted">
                              {svc.httpMethod} {svc.targetUrl}
                            </div>
                            <div className="mt-2 flex items-center justify-between text-xs text-fg-secondary">
                              <span>
                                {svc.lastLatencyMs !== null ? `${svc.lastLatencyMs} ms` : '—'} ·{' '}
                                {svc.checkIntervalSeconds}s
                              </span>
                              {canCheck && svc.isEnabled ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2 text-xs"
                                  disabled={checkNowMutation.isPending}
                                  onClick={() => checkNowMutation.mutate(svc.id)}
                                >
                                  Check
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {cursorStack.length > 1 || pagination?.hasMore ? (
                      <div className="mt-3 flex items-center justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={cursorStack.length <= 1}
                          onClick={() => setCursorStack((s) => s.slice(0, -1))}
                        >
                          Previous
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!pagination?.hasMore || !pagination.nextCursor}
                          onClick={() =>
                            pagination?.nextCursor &&
                            setCursorStack((s) => [...s, pagination.nextCursor])
                          }
                        >
                          Next
                        </Button>
                      </div>
                    ) : null}
                  </>
                )}
              </Card>
            </>
          )}
        </>
      )}

      {canCreate ? (
        <CreateServiceDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          scope={scope}
          onCreated={(svc) =>
            navigate(
              `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/services/${svc.id}`,
            )
          }
        />
      ) : null}
    </div>
  );
}
