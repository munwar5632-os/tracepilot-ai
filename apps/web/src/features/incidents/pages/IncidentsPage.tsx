import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { incidentsApi } from '@/features/incidents/api/incidents.api';
import type {
  IncidentRuleDto,
  IncidentSeverity,
  IncidentStatus,
} from '@/features/incidents/types/incident.types';
import { servicesApi } from '@/features/services/api/services.api';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { webEnv } from '@/lib/env';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { PERMISSIONS } from '@/lib/permissions/permissions';
import { IncidentInvestigations } from '@/features/investigations/InvestigationControls';
import { useUiStore } from '@/stores/ui-store';

function severityVariant(sev: IncidentSeverity) {
  if (sev === 'CRITICAL' || sev === 'HIGH') return 'critical' as const;
  if (sev === 'MEDIUM') return 'warning' as const;
  return 'info' as const;
}

function statusVariant(st: IncidentStatus) {
  if (st === 'OPEN') return 'critical' as const;
  if (st === 'ACKNOWLEDGED' || st === 'INVESTIGATING') return 'warning' as const;
  return 'healthy' as const;
}

export default function IncidentsPage() {
  const { workspaceId = '', projectId = '', environmentId = '' } = useParams();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const { activeProject, activeEnvironment, can } = useWorkspaceContext();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);

  const scope = useMemo(
    () => ({ workspaceId, projectId, environmentId }),
    [workspaceId, projectId, environmentId],
  );
  const canManage = can(PERMISSIONS.INCIDENT_MANAGE);
  const canManageRules = can(PERMISSIONS.INCIDENT_RULE_MANAGE);

  const [tab, setTab] = useState<'incidents' | 'rules'>('incidents');
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | 'ALL'>('ALL');
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('incidentId');
  const setSelectedId = (id: string | null) =>
    setSearchParams(id ? { incidentId: id } : {}, { replace: true });
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newServiceId, setNewServiceId] = useState('');
  const [newSeverity, setNewSeverity] = useState<IncidentSeverity>('MEDIUM');
  const [commentText, setCommentText] = useState('');
  const [editingRule, setEditingRule] = useState<IncidentRuleDto | null>(null);

  const servicesQuery = useQuery({
    queryKey: ['u', userId, 'inc-services', scope],
    queryFn: ({ signal }) => servicesApi.list(scope, { limit: 100, signal }),
    enabled: Boolean(userId && workspaceId && projectId && environmentId),
  });

  const incidentsQuery = useQuery({
    queryKey: ['u', userId, 'incidents', scope, statusFilter],
    queryFn: ({ signal }) =>
      incidentsApi.list(scope, statusFilter === 'ALL' ? {} : { status: statusFilter }, signal),
    enabled: Boolean(userId && workspaceId && projectId && environmentId),
  });

  const detailQuery = useQuery({
    queryKey: ['u', userId, 'incident-detail', scope, selectedId],
    queryFn: ({ signal }) => incidentsApi.getById(scope, selectedId!, signal),
    enabled: Boolean(userId && selectedId),
  });

  const rulesQuery = useQuery({
    queryKey: ['u', userId, 'incident-rules', scope],
    queryFn: ({ signal }) => incidentsApi.listRules(scope, undefined, signal),
    enabled: Boolean(userId && tab === 'rules'),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['u', userId, 'incidents', scope] });
    void queryClient.invalidateQueries({ queryKey: ['u', userId, 'incident-detail', scope] });
    void queryClient.invalidateQueries({ queryKey: ['u', userId, 'incident-rules', scope] });
  };

  useEffect(() => {
    const token = useAuthStore.getState().accessToken;
    if (!token || !workspaceId || !projectId || !environmentId) return;
    const socket = io(webEnv.apiUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      withCredentials: true,
    });
    const onConnect = () => {
      socket.emit('incidents:subscribe', { workspaceId, projectId, environmentId });
    };
    const onIncidentEvent = (ev: { type: string; severity: IncidentSeverity; title: string }) => {
      invalidateAll();
      if (
        ev.type === 'incident.created' &&
        (ev.severity === 'HIGH' || ev.severity === 'CRITICAL')
      ) {
        pushToast({
          variant: 'error',
          title: `${ev.severity} incident opened`,
          description: ev.title,
        });
      }
    };
    socket.on('connect', onConnect);
    socket.on('incidents:event', onIncidentEvent);
    return () => {
      socket.emit('incidents:unsubscribe', { workspaceId, projectId, environmentId });
      socket.off('connect', onConnect);
      socket.off('incidents:event', onIncidentEvent);
      socket.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, projectId, environmentId, userId]);

  const createMutation = useMutation({
    mutationFn: () =>
      incidentsApi.createManual(scope, {
        serviceId: newServiceId,
        title: newTitle.trim(),
        description: newDesc.trim() || undefined,
        severity: newSeverity,
      }),
    onSuccess: () => {
      invalidateAll();
      setCreateOpen(false);
      setNewTitle('');
      setNewDesc('');
      pushToast({ variant: 'success', title: 'Incident opened' });
    },
    onError: (err) =>
      pushToast({
        variant: 'error',
        title: 'Unable to create incident',
        description: getDomainErrorMessage(err),
      }),
  });

  const transitionMutation = useMutation({
    mutationFn: (args: {
      incidentId: string;
      action: 'acknowledge' | 'investigate' | 'resolve' | 'reopen';
      expectedVersion: number;
    }) =>
      incidentsApi.transition(scope, args.incidentId, args.action, {
        expectedVersion: args.expectedVersion,
      }),
    onSuccess: (res, args) => {
      queryClient.setQueryData(
        ['u', userId, 'incident-detail', scope, args.incidentId],
        (prev: { success: boolean; data: { incident: Record<string, unknown> } } | undefined) => {
          if (!prev?.data?.incident) return prev;
          return {
            ...prev,
            data: {
              ...prev.data,
              incident: {
                ...prev.data.incident,
                ...res.data.incident,
              },
            },
          };
        },
      );
      invalidateAll();
      pushToast({ variant: 'success', title: 'Incident updated' });
    },
    onError: (err) =>
      pushToast({
        variant: 'error',
        title: 'Transition failed',
        description: getDomainErrorMessage(err),
      }),
  });

  const commentMutation = useMutation({
    mutationFn: (args: { incidentId: string; comment: string }) =>
      incidentsApi.addComment(scope, args.incidentId, args.comment),
    onSuccess: () => {
      setCommentText('');
      invalidateAll();
      pushToast({ variant: 'success', title: 'Note added' });
    },
    onError: (err) =>
      pushToast({
        variant: 'error',
        title: 'Failed to add note',
        description: getDomainErrorMessage(err),
      }),
  });

  const ruleMutation = useMutation({
    mutationFn: (rule: IncidentRuleDto) =>
      incidentsApi.upsertRule(scope, {
        serviceId: null,
        ruleType: rule.ruleType,
        isEnabled: rule.isEnabled,
        severity: rule.severity,
        thresholdValue: rule.thresholdValue,
        evaluationWindowSeconds: rule.evaluationWindowSeconds,
        minSampleSize: rule.minSampleSize,
        consecutiveTriggerWindows: rule.consecutiveTriggerWindows,
        consecutiveRecoveryWindows: rule.consecutiveRecoveryWindows,
        cooldownSeconds: rule.cooldownSeconds,
      }),
    onSuccess: () => {
      setEditingRule(null);
      invalidateAll();
      pushToast({ variant: 'success', title: 'Rule saved' });
    },
    onError: (err) =>
      pushToast({
        variant: 'error',
        title: 'Unable to update rule',
        description: getDomainErrorMessage(err),
      }),
  });

  const evalMutation = useMutation({
    mutationFn: () => incidentsApi.evaluateNow(scope),
    onSuccess: (res) => {
      invalidateAll();
      pushToast({
        variant: 'success',
        title: `Evaluated ${res.data.evaluated} rules`,
        description: `Opened ${res.data.opened}, resolved ${res.data.resolved}.`,
      });
    },
    onError: (err) =>
      pushToast({
        variant: 'error',
        title: 'Evaluation failed',
        description: getDomainErrorMessage(err),
      }),
  });

  const items = incidentsQuery.data?.data.items ?? [];
  const summary = incidentsQuery.data?.data.summary ?? {
    OPEN: 0,
    ACKNOWLEDGED: 0,
    INVESTIGATING: 0,
    RESOLVED: 0,
  };
  const services = servicesQuery.data?.data ?? [];
  const detail = detailQuery.data?.data.incident ?? null;
  const rules = rulesQuery.data?.data.rules ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Incidents"
        description={
          activeProject && activeEnvironment
            ? `${activeProject.name} · ${activeEnvironment.name}`
            : 'Deterministic incident detection, lifecycle tracking, and built-in alert rules.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-border-subtle bg-surface p-0.5">
              <button
                type="button"
                onClick={() => setTab('incidents')}
                className={`rounded px-3 py-1 text-xs font-medium ${tab === 'incidents' ? 'bg-brand-mint/15 text-brand-mint' : 'text-fg-secondary hover:text-fg'}`}
              >
                Incidents
              </button>
              <button
                type="button"
                onClick={() => setTab('rules')}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1 text-xs font-medium ${tab === 'rules' ? 'bg-brand-mint/15 text-brand-mint' : 'text-fg-secondary hover:text-fg'}`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Alert rules
              </button>
            </div>

            {canManageRules ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5"
                disabled={evalMutation.isPending}
                onClick={() => evalMutation.mutate()}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${evalMutation.isPending ? 'animate-spin' : ''}`}
                />
                Evaluate rules
              </Button>
            ) : null}

            {canManage ? (
              <Button
                size="sm"
                className="h-8 gap-1.5"
                onClick={() => {
                  if (!newServiceId && services[0]) setNewServiceId(services[0].id);
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                New incident
              </Button>
            ) : null}
          </div>
        }
      />

      {tab === 'incidents' ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <div className="text-xs text-status-critical">Open</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums text-status-critical">
                  {summary.OPEN}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs text-status-warning">Acknowledged</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums text-status-warning">
                  {summary.ACKNOWLEDGED}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs text-fg-secondary">Investigating</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums text-fg">
                  {summary.INVESTIGATING}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs text-status-healthy">Resolved</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums text-status-healthy">
                  {summary.RESOLVED}
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  statusFilter === st
                    ? 'border-brand-mint bg-brand-mint/15 text-brand-mint'
                    : 'border-border-subtle bg-surface text-fg-secondary hover:text-fg'
                }`}
              >
                {st === 'ALL' ? 'All statuses' : st}
              </button>
            ))}
          </div>

          {incidentsQuery.isError ? (
            <ErrorState
              title="Unable to load incidents"
              description={getDomainErrorMessage(incidentsQuery.error)}
              onRetry={() => void incidentsQuery.refetch()}
            />
          ) : items.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No incidents in this view"
              description="All evaluated services are currently clear of active incidents for the selected filter."
            />
          ) : (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-[11px] uppercase tracking-wider text-fg-muted">
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">Severity</th>
                      <th className="px-3 py-2.5 font-medium">Incident</th>
                      <th className="px-3 py-2.5 font-medium">Service</th>
                      <th className="px-3 py-2.5 font-medium">Source</th>
                      <th className="px-4 py-2.5 text-right font-medium">Opened</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle/70">
                    {items.map((inc) => (
                      <tr
                        key={inc.id}
                        onClick={() => setSelectedId(inc.id)}
                        className="cursor-pointer transition-colors hover:bg-elevated/40"
                      >
                        <td className="px-4 py-2.5">
                          <Badge variant={statusVariant(inc.status)}>{inc.status}</Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={severityVariant(inc.severity)}>{inc.severity}</Badge>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-fg">{inc.title}</td>
                        <td className="px-3 py-2.5 text-fg-secondary">{inc.serviceName}</td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-fg-muted">
                          {inc.source}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[11px] text-fg-muted">
                          {new Date(inc.openedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-4 w-4 text-brand-mint" />
              Built-in deterministic alert rules
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-y border-border-subtle text-[11px] uppercase tracking-wider text-fg-muted">
                    <th className="px-4 py-2.5 font-medium">Rule</th>
                    <th className="px-3 py-2.5 font-medium">State</th>
                    <th className="px-3 py-2.5 font-medium">Severity</th>
                    <th className="px-3 py-2.5 font-medium">Threshold</th>
                    <th className="px-3 py-2.5 font-medium">Window</th>
                    <th className="px-3 py-2.5 font-medium">Trigger / Recover</th>
                    <th className="px-4 py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle/70">
                  {rules.map((r) => (
                    <tr key={r.ruleType} className="hover:bg-elevated/30">
                      <td className="px-4 py-3">
                        <div className="font-medium text-fg">{r.label}</div>
                        <div className="text-[11px] text-fg-muted">{r.description}</div>
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant={r.isEnabled ? 'mint' : 'neutral'}>
                          {r.isEnabled ? 'Enabled' : 'Disabled'}
                        </Badge>
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant={severityVariant(r.severity)}>{r.severity}</Badge>
                      </td>
                      <td className="px-3 py-3 font-mono text-fg-secondary">
                        {r.thresholdValue} {r.unit}
                      </td>
                      <td className="px-3 py-3 font-mono text-fg-secondary">
                        {r.evaluationWindowSeconds}s
                      </td>
                      <td className="px-3 py-3 font-mono text-fg-secondary">
                        {r.consecutiveTriggerWindows} / {r.consecutiveRecoveryWindows}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canManageRules ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => setEditingRule({ ...r })}
                          >
                            Configure
                          </Button>
                        ) : (
                          <span className="text-[11px] text-fg-muted">Read-only</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Incident Detail Drawer */}
      <Dialog
        open={Boolean(selectedId)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      >
        <DialogContent className="flex max-h-[88vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b border-border-subtle px-6 py-4 pr-12">
            <div className="flex flex-wrap items-center gap-2">
              {detail ? (
                <Badge variant={statusVariant(detail.status)}>{detail.status}</Badge>
              ) : null}
              {detail ? (
                <Badge variant={severityVariant(detail.severity)}>{detail.severity}</Badge>
              ) : null}
              {detail ? (
                <span className="font-mono text-[11px] text-fg-muted">v{detail.version}</span>
              ) : null}
            </div>
            <DialogTitle className="mt-1">{detail?.title ?? 'Loading incident…'}</DialogTitle>
            <DialogDescription>
              {detail ? (
                <>
                  Service:{' '}
                  <Link
                    to={`/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/services/${detail.serviceId}`}
                    className="text-brand-mint hover:underline"
                  >
                    {detail.serviceName}
                  </Link>{' '}
                  · Source: {detail.source}
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          {detail ? (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
              {detail.description ? (
                <p className="text-xs leading-relaxed text-fg-secondary">{detail.description}</p>
              ) : null}

              {canManage ? (
                <div className="flex flex-wrap items-center gap-2">
                  {detail.status === 'OPEN' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={transitionMutation.isPending}
                      onClick={() =>
                        transitionMutation.mutate({
                          incidentId: detail.id,
                          action: 'acknowledge',
                          expectedVersion: detail.version,
                        })
                      }
                    >
                      Acknowledge
                    </Button>
                  ) : null}
                  {detail.status === 'OPEN' || detail.status === 'ACKNOWLEDGED' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={transitionMutation.isPending}
                      onClick={() =>
                        transitionMutation.mutate({
                          incidentId: detail.id,
                          action: 'investigate',
                          expectedVersion: detail.version,
                        })
                      }
                    >
                      Start investigation
                    </Button>
                  ) : null}
                  {detail.status !== 'RESOLVED' ? (
                    <Button
                      size="sm"
                      disabled={transitionMutation.isPending}
                      onClick={() =>
                        transitionMutation.mutate({
                          incidentId: detail.id,
                          action: 'resolve',
                          expectedVersion: detail.version,
                        })
                      }
                    >
                      Resolve
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={transitionMutation.isPending}
                      onClick={() =>
                        transitionMutation.mutate({
                          incidentId: detail.id,
                          action: 'reopen',
                          expectedVersion: detail.version,
                        })
                      }
                    >
                      Reopen
                    </Button>
                  )}
                </div>
              ) : null}

              <IncidentInvestigations
                scope={scope}
                incidentId={detail.id}
                userId={userId}
                canCreate={can(PERMISSIONS.AI_INVESTIGATION_CREATE)}
              />

              <div className="space-y-2">
                <div className="text-xs font-semibold text-fg">Timeline</div>
                <div className="space-y-2 rounded-lg border border-border-subtle bg-elevated/25 p-3">
                  {detail.timelineEvents.map((ev) => (
                    <div key={ev.id} className="space-y-0.5 border-l-2 border-border-strong pl-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium text-fg">{ev.summary}</span>
                        <Badge variant="neutral" className="text-[10px]">
                          {ev.actorType}
                        </Badge>
                        <span className="font-mono text-[10px] text-fg-muted">
                          {new Date(ev.createdAt).toLocaleString()}
                        </span>
                      </div>
                      {ev.comment ? (
                        <p className="text-xs text-fg-secondary">{ev.comment}</p>
                      ) : null}
                      {ev.metadata &&
                      typeof ev.metadata === 'object' &&
                      'windowStart' in ev.metadata ? (
                        <div className="mt-1.5 space-y-1.5 rounded border border-border-subtle bg-surface/80 p-2 text-[11px] text-fg-secondary">
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono">
                            <span>
                              Rule:{' '}
                              <strong className="text-fg">
                                {String(ev.metadata.ruleType ?? '')}
                              </strong>
                            </span>
                            <span>
                              Observed:{' '}
                              <strong className="text-fg">
                                {String(ev.metadata.observedValue ?? 'n/a')}{' '}
                                {String(ev.metadata.unit ?? '')}
                              </strong>
                            </span>
                            <span>
                              Threshold:{' '}
                              <strong className="text-fg">
                                {String(ev.metadata.thresholdValue ?? 'n/a')}{' '}
                                {String(ev.metadata.unit ?? '')}
                              </strong>
                            </span>
                            <span>
                              Window:{' '}
                              {new Date(String(ev.metadata.windowStart)).toLocaleTimeString()}–
                              {new Date(String(ev.metadata.windowEnd)).toLocaleTimeString()}
                            </span>
                          </div>
                          {Array.isArray(ev.metadata.healthChecks) &&
                          ev.metadata.healthChecks.length > 0 ? (
                            <div className="text-[10px]">
                              <span className="font-semibold text-fg">Health checks:</span>{' '}
                              {(ev.metadata.healthChecks as Array<Record<string, unknown>>)
                                .map(
                                  (c) =>
                                    `${String(c.outcome)}${c.httpStatusCode ? ` (${String(c.httpStatusCode)})` : ''}${c.latencyMs ? ` ${String(c.latencyMs)}ms` : ''}`,
                                )
                                .join(' · ')}
                            </div>
                          ) : null}
                          {Array.isArray(ev.metadata.errorLogs) &&
                          ev.metadata.errorLogs.length > 0 ? (
                            <div className="space-y-0.5">
                              <div className="text-[10px] font-semibold text-fg">
                                Related ERROR/FATAL logs ({ev.metadata.errorLogs.length}):
                              </div>
                              {(ev.metadata.errorLogs as Array<Record<string, unknown>>)
                                .slice(0, 5)
                                .map((l) => (
                                  <div
                                    key={String(l.id)}
                                    className="truncate font-mono text-[10px] text-fg-muted"
                                  >
                                    [{String(l.level)}] {String(l.message)}
                                    {l.traceId ? ` (trace: ${String(l.traceId)})` : ''}
                                  </div>
                                ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              {canManage ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!commentText.trim()) return;
                    commentMutation.mutate({ incidentId: detail.id, comment: commentText.trim() });
                  }}
                  className="space-y-2"
                >
                  <Label htmlFor="inc-comment" className="text-xs">
                    Add investigation note
                  </Label>
                  <Textarea
                    id="inc-comment"
                    rows={2}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Record findings, hypotheses, or mitigation steps…"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={commentMutation.isPending || !commentText.trim()}
                  >
                    Post note
                  </Button>
                </form>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Manual Incident Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-status-warning" />
              Open manual incident
            </DialogTitle>
            <DialogDescription>
              Track an operational issue manually with full timeline history.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newServiceId || !newTitle.trim()) return;
              createMutation.mutate();
            }}
            className="space-y-3"
          >
            <div className="space-y-1">
              <Label>Service</Label>
              <Select value={newServiceId} onValueChange={setNewServiceId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select service" />
                </SelectTrigger>
                <SelectContent>
                  {services.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="inc-title">Title</Label>
              <Input
                id="inc-title"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Elevated checkout latency"
              />
            </div>
            <div className="space-y-1">
              <Label>Severity</Label>
              <Select
                value={newSeverity}
                onValueChange={(v) => setNewSeverity(v as IncidentSeverity)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="LOW">LOW</SelectItem>
                  <SelectItem value="MEDIUM">MEDIUM</SelectItem>
                  <SelectItem value="HIGH">HIGH</SelectItem>
                  <SelectItem value="CRITICAL">CRITICAL</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="inc-desc">Description</Label>
              <Textarea
                id="inc-desc"
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Initial impact or symptoms…"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending || !newTitle.trim() || !newServiceId}
              >
                Open incident
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Rule Configuration Dialog */}
      <Dialog
        open={Boolean(editingRule)}
        onOpenChange={(open) => {
          if (!open) setEditingRule(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingRule?.label}</DialogTitle>
            <DialogDescription>{editingRule?.description}</DialogDescription>
          </DialogHeader>
          {editingRule ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ruleMutation.mutate(editingRule);
              }}
              className="space-y-3 text-xs"
            >
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={editingRule.isEnabled}
                  onChange={(e) => setEditingRule({ ...editingRule, isEnabled: e.target.checked })}
                />
                <span className="font-medium text-fg">Rule enabled</span>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Threshold ({editingRule.unit})</Label>
                  <Input
                    type="number"
                    step="any"
                    value={editingRule.thresholdValue}
                    onChange={(e) =>
                      setEditingRule({
                        ...editingRule,
                        thresholdValue: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>Severity</Label>
                  <Select
                    value={editingRule.severity}
                    onValueChange={(v) =>
                      setEditingRule({ ...editingRule, severity: v as IncidentSeverity })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="LOW">LOW</SelectItem>
                      <SelectItem value="MEDIUM">MEDIUM</SelectItem>
                      <SelectItem value="HIGH">HIGH</SelectItem>
                      <SelectItem value="CRITICAL">CRITICAL</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Window (sec)</Label>
                  <Input
                    type="number"
                    min={15}
                    value={editingRule.evaluationWindowSeconds}
                    onChange={(e) =>
                      setEditingRule({
                        ...editingRule,
                        evaluationWindowSeconds: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>Min sample size</Label>
                  <Input
                    type="number"
                    min={1}
                    value={editingRule.minSampleSize}
                    onChange={(e) =>
                      setEditingRule({
                        ...editingRule,
                        minSampleSize: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>Trigger windows</Label>
                  <Input
                    type="number"
                    min={1}
                    value={editingRule.consecutiveTriggerWindows}
                    onChange={(e) =>
                      setEditingRule({
                        ...editingRule,
                        consecutiveTriggerWindows: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>Recovery windows</Label>
                  <Input
                    type="number"
                    min={1}
                    value={editingRule.consecutiveRecoveryWindows}
                    onChange={(e) =>
                      setEditingRule({
                        ...editingRule,
                        consecutiveRecoveryWindows: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditingRule(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={ruleMutation.isPending}>
                  Save rule
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
