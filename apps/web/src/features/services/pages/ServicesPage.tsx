import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Pause, Play, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useMonitoringSubscription } from '@/hooks/useMonitoringSubscription';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { ServiceStatusBadge } from '@/features/monitoring/components/ServiceStatusBadge';
import { servicesApi, type ServiceScope } from '@/features/services/api/services.api';
import { CreateServiceDialog } from '@/features/services/components/CreateServiceDialog';
import type { MonitoredServiceDto, ServiceType } from '@/features/services/types/service.types';

const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  HEALTH_ENDPOINT: 'Health endpoint',
  HTTP_API: 'HTTP API',
  WEB_APPLICATION: 'Web application',
};
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { PERMISSIONS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import type { ServiceStatus } from '@/lib/realtime/socket.types';
import { formatDateTime } from '@/lib/utils/format';
import { useUiStore } from '@/stores/ui-store';

export default function ServicesPage() {
  const { workspaceId = '', projectId = '', environmentId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? '';
  const { activeProject, activeEnvironment, can } = useWorkspaceContext();
  const pushToast = useUiStore((s) => s.pushToast);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [statusFilter, setStatusFilter] = useState<ServiceStatus | 'ALL'>('ALL');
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

  const query = useQuery({
    queryKey: queryKeys.workspaces.serviceList(userId, workspaceId, projectId, environmentId, {
      limit: 20,
      cursor: currentCursor,
      search: debouncedSearch || undefined,
      status: statusFilter === 'ALL' ? undefined : statusFilter,
    }),
    queryFn: ({ signal }) =>
      servicesApi.list(scope, {
        limit: 20,
        cursor: currentCursor,
        search: debouncedSearch || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        signal,
      }),
    enabled: Boolean(userId && isVerified && workspaceId && projectId && environmentId),
  });

  const invalidate = () => {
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

  const checkMutation = useMutation({
    mutationFn: (serviceId: string) => servicesApi.checkNow(scope, serviceId),
    onSuccess: (res) => {
      invalidate();
      pushToast({
        variant: res.data.check.outcome === 'SUCCESS' ? 'success' : 'warning',
        title: `${res.data.service.name}: ${res.data.check.outcome}`,
        description: `${res.data.check.latencyMs} ms`,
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
      invalidate();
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

  const services = query.data?.data ?? [];
  const pagination = query.data?.pagination;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Services"
        description={
          activeProject && activeEnvironment
            ? `Monitored endpoints in ${activeProject.name} · ${activeEnvironment.name}`
            : 'Manage registered health check endpoints'
        }
        actions={
          canCreate ? (
            <Button size="sm" className="gap-1.5" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add service
            </Button>
          ) : undefined
        }
      />

      <Card className="p-4">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or slug…"
            aria-label="Search services"
            className="h-8 w-full text-xs sm:w-64"
          />
          <Select
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as ServiceStatus | 'ALL')}
          >
            <SelectTrigger className="h-8 w-40 text-xs" aria-label="Filter by status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              <SelectItem value="HEALTHY">Healthy</SelectItem>
              <SelectItem value="DEGRADED">Degraded</SelectItem>
              <SelectItem value="DOWN">Down</SelectItem>
              <SelectItem value="PAUSED">Paused</SelectItem>
              <SelectItem value="UNKNOWN">Unknown</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {query.isLoading ? (
          <LoadingState label="Loading services…" rows={4} />
        ) : query.isError ? (
          <ErrorState
            title="Could not load services"
            description={getDomainErrorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        ) : services.length === 0 ? (
          <EmptyState
            title="No services registered"
            description="Register an approved HTTP or HTTPS endpoint to start automated monitoring."
            action={
              canCreate ? (
                <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
                  <Plus className="h-3.5 w-3.5" />
                  Add service
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border-subtle text-fg-secondary">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Type</th>
                    <th className="px-3 py-2 font-medium">Interval</th>
                    <th className="px-3 py-2 font-medium">Latency</th>
                    <th className="px-3 py-2 font-medium">Last checked</th>
                    <th className="py-2 pl-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {services.map((svc) => (
                    <tr key={svc.id} className="hover:bg-elevated/40">
                      <td className="py-2.5 pr-3">
                        <Link
                          to={`/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/services/${svc.id}`}
                          className="font-medium text-fg hover:text-brand-mint hover:underline"
                        >
                          {svc.name}
                        </Link>
                        <div className="truncate font-mono text-[11px] text-fg-muted">
                          {svc.targetUrl}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <ServiceStatusBadge status={svc.currentStatus} />
                      </td>
                      <td className="px-3 py-2.5 text-fg-secondary">
                        {SERVICE_TYPE_LABELS[svc.serviceType] ?? svc.serviceType}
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
                              className="h-7 px-2"
                              disabled={checkMutation.isPending}
                              onClick={() => checkMutation.mutate(svc.id)}
                              aria-label={`Run check for ${svc.name}`}
                            >
                              <Activity className="h-3.5 w-3.5" />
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
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-2.5 md:hidden">
              {services.map((svc) => (
                <div
                  key={svc.id}
                  className="rounded-md border border-border-subtle bg-elevated/30 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={`/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/services/${svc.id}`}
                      className="min-w-0 truncate text-sm font-medium text-fg"
                    >
                      {svc.name}
                    </Link>
                    <ServiceStatusBadge status={svc.currentStatus} />
                  </div>
                  <div className="mt-1 truncate font-mono text-[11px] text-fg-muted">
                    {svc.targetUrl}
                  </div>
                </div>
              ))}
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
                    pagination?.nextCursor && setCursorStack((s) => [...s, pagination.nextCursor])
                  }
                >
                  Next
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Card>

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
