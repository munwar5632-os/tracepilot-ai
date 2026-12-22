import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowLeft,
  Clock,
  Pause,
  PauseCircle,
  Pencil,
  Play,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useMonitoringSubscription } from '@/hooks/useMonitoringSubscription';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { ServiceLogsSection } from '@/features/logs/components/ServiceLogsSection';
import { ServiceMetricsSection } from '@/features/metrics/components/ServiceMetricsSection';
import { monitoringApi } from '@/features/monitoring/api/monitoring.api';
import { CheckHistoryTable } from '@/features/monitoring/components/CheckHistoryTable';
import { LatencyChart } from '@/features/monitoring/components/LatencyChart';
import { LiveConnectionStatus } from '@/features/monitoring/components/LiveConnectionStatus';
import { ServiceStatusBadge } from '@/features/monitoring/components/ServiceStatusBadge';
import { ServiceStatusTimeline } from '@/features/monitoring/components/ServiceStatusTimeline';
import { SuccessRateChart } from '@/features/monitoring/components/SuccessRateChart';
import { TimeRangeSelector } from '@/features/monitoring/components/TimeRangeSelector';
import type { StatsRange } from '@/features/monitoring/types/monitoring.types';
import { servicesApi, type ServiceScope } from '@/features/services/api/services.api';
import { EditServiceDialog } from '@/features/services/components/EditServiceDialog';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { useRealtimeConnection } from '@/hooks/useRealtimeConnection';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { PERMISSIONS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import type { CheckFailureCategory, CheckOutcome } from '@/lib/realtime/socket.types';
import { formatDateTime } from '@/lib/utils/format';
import { useUiStore } from '@/stores/ui-store';

export default function ServiceDetailsPage() {
  const { workspaceId = '', projectId = '', environmentId = '', serviceId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const from = searchParams.get('from') ?? undefined;
  const to = searchParams.get('to') ?? undefined;
  const historyWindow = from && to ? { from, to } : undefined;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? '';
  const { activeEnvironment, can } = useWorkspaceContext();
  const pushToast = useUiStore((s) => s.pushToast);
  const connectionState = useRealtimeConnection();

  const [range, setRange] = useState<StatsRange>('15m');
  const [outcomeFilter, setOutcomeFilter] = useState<CheckOutcome | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<CheckFailureCategory | 'ALL'>('ALL');
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);

  const scope: ServiceScope = { workspaceId, projectId, environmentId };
  const canCheck = can(PERMISSIONS.SERVICE_CHECK);
  const canEdit = can(PERMISSIONS.SERVICE_UPDATE);
  const canPause = can(PERMISSIONS.SERVICE_PAUSE);
  const canResume = can(PERMISSIONS.SERVICE_RESUME);
  const canArchive = can(PERMISSIONS.SERVICE_ARCHIVE);
  const currentCursor = cursorStack[cursorStack.length - 1] ?? null;

  useEffect(() => {
    setCursorStack([null]);
  }, [serviceId, outcomeFilter, categoryFilter]);

  useMonitoringSubscription(
    workspaceId && projectId && environmentId && serviceId
      ? { workspaceId, projectId, environmentId, serviceId }
      : null,
  );

  const pollInterval = historyWindow || connectionState === 'live' ? false : 15_000;
  const enabled = Boolean(
    userId && isVerified && workspaceId && projectId && environmentId && serviceId,
  );

  const serviceQuery = useQuery({
    queryKey: queryKeys.workspaces.serviceDetail(
      userId,
      workspaceId,
      projectId,
      environmentId,
      serviceId,
    ),
    queryFn: ({ signal }) => servicesApi.getById(scope, serviceId, signal),
    enabled,
    refetchInterval: pollInterval,
  });

  const statsQuery = useQuery({
    queryKey: [
      ...queryKeys.workspaces.serviceStats(
        userId,
        workspaceId,
        projectId,
        environmentId,
        serviceId,
        range,
      ),
      historyWindow,
    ],
    queryFn: ({ signal }) =>
      monitoringApi.getServiceStatistics(scope, serviceId, range, signal, historyWindow),
    enabled,
    refetchInterval: pollInterval,
  });

  const tsQuery = useQuery({
    queryKey: [
      ...queryKeys.workspaces.serviceTimeSeries(
        userId,
        workspaceId,
        projectId,
        environmentId,
        serviceId,
        range,
      ),
      historyWindow,
    ],
    queryFn: ({ signal }) =>
      monitoringApi.getServiceTimeSeries(scope, serviceId, range, undefined, signal, historyWindow),
    enabled,
    refetchInterval: pollInterval,
  });

  const checksQuery = useQuery({
    queryKey: [
      ...queryKeys.workspaces.serviceChecks(
        userId,
        workspaceId,
        projectId,
        environmentId,
        serviceId,
        {
          limit: 20,
          from,
          to,
          cursor: currentCursor,
          outcome: outcomeFilter === 'ALL' ? undefined : outcomeFilter,
          failureCategory: categoryFilter === 'ALL' ? undefined : categoryFilter,
        },
      ),
      historyWindow,
    ],
    queryFn: ({ signal }) =>
      monitoringApi.listChecks(scope, serviceId, {
        limit: 20,
        from,
        to,
        cursor: currentCursor,
        outcome: outcomeFilter === 'ALL' ? undefined : outcomeFilter,
        failureCategory: categoryFilter === 'ALL' ? undefined : categoryFilter,
        signal,
      }),
    enabled,
    refetchInterval: pollInterval,
  });

  const invalidateScope = () => {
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
    mutationFn: () => servicesApi.checkNow(scope, serviceId),
    onSuccess: (res) => {
      invalidateScope();
      pushToast({
        variant: res.data.check.outcome === 'SUCCESS' ? 'success' : 'warning',
        title: `Manual check: ${res.data.check.outcome}`,
        description: `${res.data.check.latencyMs} ms${res.data.check.httpStatusCode ? ` · HTTP ${res.data.check.httpStatusCode}` : ''}`,
      });
    },
    onError: (err) => {
      pushToast({
        variant: 'error',
        title: 'Manual check failed',
        description: getDomainErrorMessage(err),
      });
    },
  });

  const pauseResumeMutation = useMutation({
    mutationFn: (currentlyEnabled: boolean) =>
      currentlyEnabled ? servicesApi.pause(scope, serviceId) : servicesApi.resume(scope, serviceId),
    onSuccess: (res) => {
      invalidateScope();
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

  const archiveMutation = useMutation({
    mutationFn: () => servicesApi.archive(scope, serviceId),
    onSuccess: () => {
      invalidateScope();
      pushToast({ variant: 'success', title: 'Service archived' });
      navigate(
        `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/services`,
      );
    },
    onError: (err) => {
      pushToast({
        variant: 'error',
        title: 'Archive failed',
        description: getDomainErrorMessage(err),
      });
    },
  });

  if (serviceQuery.isLoading) {
    return <LoadingState label="Loading service details…" rows={5} />;
  }

  if (serviceQuery.isError || !serviceQuery.data) {
    return (
      <ErrorState
        title="Service unavailable"
        description={getDomainErrorMessage(serviceQuery.error)}
        onRetry={() => void serviceQuery.refetch()}
      />
    );
  }

  const service = serviceQuery.data.data.service;
  const stats = statsQuery.data?.data.statistics;
  const buckets = tsQuery.data?.data.timeseries.buckets ?? [];
  const checks = checksQuery.data?.data ?? [];
  const pagination = checksQuery.data?.pagination;

  const monitoringUrl = `/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/monitoring`;

  return (
    <div className="space-y-5">
      <Link
        to={monitoringUrl}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-secondary hover:text-fg"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to Monitoring
      </Link>

      {historyWindow && (
        <p className="text-xs text-fg-secondary">
          Historical evidence window: {from} to {to}
        </p>
      )}
      <PageHeader
        title={service.name}
        description={`${activeEnvironment?.name ?? 'Environment'} · Last checked ${
          service.lastCheckedAt ? formatDateTime(service.lastCheckedAt) : 'Never'
        }`}
        className="[&_p]:whitespace-nowrap"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ServiceStatusBadge status={service.currentStatus} />
            <LiveConnectionStatus state={connectionState} />
            <TimeRangeSelector value={range} onChange={setRange} />
            {canCheck && service.isEnabled ? (
              <Button
                size="sm"
                className="h-8 gap-1.5"
                disabled={checkNowMutation.isPending}
                onClick={() => checkNowMutation.mutate()}
              >
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                {checkNowMutation.isPending ? 'Checking…' : 'Run check now'}
              </Button>
            ) : null}
            {canEdit ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5"
                onClick={() => setEditOpen(true)}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Edit
              </Button>
            ) : null}
            {(service.isEnabled ? canPause : canResume) ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5"
                disabled={pauseResumeMutation.isPending}
                onClick={() => pauseResumeMutation.mutate(service.isEnabled)}
              >
                {service.isEnabled ? (
                  <>
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Resume
                  </>
                )}
              </Button>
            ) : null}
            {canArchive ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-status-critical hover:text-status-critical"
                onClick={() => setArchiveOpen(true)}
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                Archive
              </Button>
            ) : null}
          </div>
        }
      />

      {/* Contextual Status Banner (compact when HEALTHY) */}
      {service.currentStatus === 'DOWN' ? (
        <div
          role="status"
          className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-status-critical/40 bg-status-critical/10 px-4 py-3 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-critical" aria-hidden="true" />
            <div>
              <div className="font-semibold text-status-critical">
                Service is down ({service.consecutiveFailures} consecutive failure
                {service.consecutiveFailures === 1 ? '' : 's'})
              </div>
              <div className="mt-0.5 text-fg-secondary">
                {checks[0]?.failureCategory
                  ? `Latest failure: ${checks[0].failureCategory}${
                      checks[0].httpStatusCode !== null ? ` (HTTP ${checks[0].httpStatusCode})` : ''
                    } · `
                  : ''}
                Last checked{' '}
                {service.lastCheckedAt ? formatDateTime(service.lastCheckedAt) : 'Never'}
                {service.lastSuccessfulAt
                  ? ` · Last success ${formatDateTime(service.lastSuccessfulAt)}`
                  : ''}
              </div>
            </div>
          </div>
        </div>
      ) : service.currentStatus === 'DEGRADED' ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-status-warning/40 bg-status-warning/10 px-4 py-3 text-xs"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-status-warning"
            aria-hidden="true"
          />
          <div>
            <div className="font-semibold text-status-warning">
              Service is degraded ({service.consecutiveFailures} of {service.failureThreshold}{' '}
              failures before Down)
            </div>
            <div className="mt-0.5 text-fg-secondary">
              {checks[0]?.failureCategory
                ? `Latest failed observation: ${checks[0].failureCategory}${
                    checks[0].httpStatusCode !== null ? ` (HTTP ${checks[0].httpStatusCode})` : ''
                  }`
                : 'Recent check did not meet expected health criteria.'}
            </div>
          </div>
        </div>
      ) : service.currentStatus === 'PAUSED' ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-strong bg-elevated px-4 py-3 text-xs"
        >
          <div className="flex items-center gap-2.5">
            <PauseCircle className="h-4 w-4 shrink-0 text-fg-secondary" aria-hidden="true" />
            <span className="text-fg-secondary">
              <strong className="font-semibold text-fg">Monitoring is paused.</strong> Scheduled
              health checks are stopped until you resume monitoring.
            </span>
          </div>
          {canResume ? (
            <Button
              size="sm"
              variant="outline"
              className="h-7 gap-1.5 text-xs"
              disabled={pauseResumeMutation.isPending}
              onClick={() => pauseResumeMutation.mutate(false)}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Resume monitoring
            </Button>
          ) : null}
        </div>
      ) : service.currentStatus === 'UNKNOWN' ? (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-lg border border-border-subtle bg-elevated/60 px-4 py-3 text-xs text-fg-secondary"
        >
          <Clock className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
          <span>
            Awaiting the first valid health check observation to determine service status.
          </span>
        </div>
      ) : null}

      {/* KPI Metrics (2-column mobile, 6-column desktop) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Card className="p-3">
          <div className="text-[11px] font-medium text-fg-secondary">Scheduled success</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-fg">
            {stats?.scheduledSuccessPercentage !== null &&
            stats?.scheduledSuccessPercentage !== undefined
              ? `${stats.scheduledSuccessPercentage}%`
              : '—'}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-medium text-fg-secondary">Coverage</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-fg">
            {stats?.monitoringCoveragePercentage !== null &&
            stats?.monitoringCoveragePercentage !== undefined
              ? `${stats.monitoringCoveragePercentage}%`
              : '—'}
          </div>
          {stats && stats.totalExpectedChecks > 0 ? (
            <div className="text-[11px] text-fg-muted">
              {stats.totalCompletedChecks}/{stats.totalExpectedChecks} slots
            </div>
          ) : null}
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-medium text-fg-secondary">Latest latency</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-fg">
            {service.lastLatencyMs !== null ? `${service.lastLatencyMs} ms` : '—'}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-medium text-fg-secondary">Average latency</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-fg">
            {stats?.averageLatencyMs !== null && stats?.averageLatencyMs !== undefined
              ? `${stats.averageLatencyMs} ms`
              : '—'}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-medium text-fg-secondary">P95 latency</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-fg">
            {stats?.p95LatencyMs !== null && stats?.p95LatencyMs !== undefined
              ? `${stats.p95LatencyMs} ms`
              : '—'}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-medium text-fg-secondary">Checks / Failed</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-fg">
            {stats?.totalCompletedChecks ?? 0} /{' '}
            <span className={stats && stats.failedChecks > 0 ? 'text-status-critical' : ''}>
              {stats?.failedChecks ?? 0}
            </span>
          </div>
        </Card>
      </div>

      {/* Health Timeline Strip */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="text-sm font-semibold text-fg">Recent health timeline</h2>
          <p className="text-xs text-fg-secondary">
            Latest observations (green = passed, red = failed, neutral = no data)
          </p>
        </div>
        <ServiceStatusTimeline checks={checks} maxBars={32} />
      </Card>

      {/* Interactive Charts */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <LatencyChart buckets={buckets} range={range} />
        </div>
        <div className="xl:col-span-5">
          <SuccessRateChart buckets={buckets} range={range} />
        </div>
      </div>

      {/* Configuration */}
      <Card className="p-4">
        <h2 className="mb-3 text-sm font-semibold text-fg">Monitoring configuration</h2>
        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div className="col-span-2">
            <div className="text-fg-muted">Approved endpoint</div>
            <div className="truncate font-mono text-fg">{service.targetUrl}</div>
          </div>
          <div>
            <div className="text-fg-muted">Method / Expected</div>
            <div className="font-mono text-fg">
              {service.httpMethod} · HTTP {service.expectedStatusCode}
            </div>
          </div>
          <div>
            <div className="text-fg-muted">Interval / Timeout</div>
            <div className="text-fg">
              {service.checkIntervalSeconds}s / {service.timeoutMs} ms
            </div>
          </div>
          <div>
            <div className="text-fg-muted">Failure threshold</div>
            <div className="text-fg">{service.failureThreshold} consecutive failures</div>
          </div>
          <div>
            <div className="text-fg-muted">Recovery threshold</div>
            <div className="text-fg">{service.recoveryThreshold} consecutive successes</div>
          </div>
          <div>
            <div className="text-fg-muted">Config version</div>
            <div className="font-mono text-fg">v{service.configurationVersion}</div>
          </div>
          <div>
            <div className="text-fg-muted">P50 / P99 latency</div>
            <div className="font-mono text-fg">
              {stats?.p50LatencyMs !== null && stats?.p50LatencyMs !== undefined
                ? `${stats.p50LatencyMs} ms`
                : '—'}{' '}
              /{' '}
              {stats?.p99LatencyMs !== null && stats?.p99LatencyMs !== undefined
                ? `${stats.p99LatencyMs} ms`
                : '—'}
            </div>
          </div>
        </div>
      </Card>

      {/* Check History */}
      <Card className="p-4">
        <h2 id="check-history" className="mb-3 text-sm font-semibold text-fg">
          Check history
        </h2>
        {from && to && (
          <p className="mb-3 text-xs text-fg-secondary">
            Historical evidence window: {from} to {to}
          </p>
        )}
        <CheckHistoryTable
          checks={checks}
          isLoading={checksQuery.isLoading}
          outcomeFilter={outcomeFilter}
          categoryFilter={categoryFilter}
          onOutcomeChange={setOutcomeFilter}
          onCategoryChange={setCategoryFilter}
          hasMore={Boolean(pagination?.hasMore)}
          canGoPrev={cursorStack.length > 1}
          onNextPage={() =>
            pagination?.nextCursor && setCursorStack((s) => [...s, pagination.nextCursor])
          }
          onPrevPage={() => setCursorStack((s) => s.slice(0, -1))}
        />
      </Card>

      {!historyWindow && can(PERMISSIONS.METRIC_READ) ? (
        <ServiceMetricsSection scope={scope} serviceId={service.id} />
      ) : null}

      {!historyWindow && (
        <ServiceLogsSection
          scope={scope}
          serviceId={service.id}
          serviceName={service.name}
          canReadLogs={can(PERMISSIONS.LOG_READ)}
          canReadCredentials={can(PERMISSIONS.INGESTION_CREDENTIAL_READ)}
          canManageCredentials={can(PERMISSIONS.INGESTION_CREDENTIAL_MANAGE)}
        />
      )}

      {canEdit ? (
        <EditServiceDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          scope={scope}
          service={service}
        />
      ) : null}

      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title="Archive monitored service?"
        description={`"${service.name}" will stop receiving scheduled checks and be hidden from active lists. Historical check records are preserved.`}
        confirmLabel="Archive service"
        destructive
        onConfirm={() => archiveMutation.mutate()}
      />
    </div>
  );
}
