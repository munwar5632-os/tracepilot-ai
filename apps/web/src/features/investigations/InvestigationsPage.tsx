import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Sparkles, ArrowUpRight } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { LoadingState } from '@/components/feedback/LoadingState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { servicesApi } from '@/features/services/api/services.api';
import { PERMISSIONS, hasPermission } from '@/lib/permissions/permissions';
import {
  investigationsApi,
  canPollInvestigation,
  investigationPath,
  scopePath,
  type InvestigationStatus,
} from './investigations-api';
import { active, investigationKey, useInvestigationUpdates } from './use-investigations';
import { InvestigationBadge } from './InvestigationControls';
import { duration, timestamp } from './investigation-format';

export function InvestigationsRedirectPage() {
  const {
    activeWorkspaceId,
    activeProjectId,
    activeEnvironmentId,
    workspacesQuery,
    projectsQuery,
    environmentsQuery,
  } = useWorkspaceContext();
  if (workspacesQuery.isLoading || projectsQuery.isLoading || environmentsQuery.isLoading)
    return <LoadingState label="Opening AI investigations" />;
  if (activeWorkspaceId && activeProjectId && activeEnvironmentId)
    return (
      <Navigate
        replace
        to={
          scopePath({
            workspaceId: activeWorkspaceId,
            projectId: activeProjectId,
            environmentId: activeEnvironmentId,
          }) + '/investigations'
        }
      />
    );
  return <Navigate replace to="/workspaces" />;
}

export default function InvestigationsPage() {
  const { workspaceId = '', projectId = '', environmentId = '' } = useParams();
  const scope = { workspaceId, projectId, environmentId };
  const { userId: currentUserId, workspaces, workspacesQuery } = useWorkspaceContext();
  const userId = currentUserId ?? '';
  const role = workspaces.find((w) => w.id === workspaceId)?.role;
  const allowed = Boolean(userId && hasPermission(role, PERMISSIONS.AI_INVESTIGATION_READ));
  const canCreate = hasPermission(role, PERMISSIONS.AI_INVESTIGATION_CREATE);
  const [status, setStatus] = useState<InvestigationStatus | 'ALL'>('ALL');
  const [serviceId, setServiceId] = useState('');
  const filters = {
    status: status === 'ALL' ? undefined : status,
    serviceId: serviceId || undefined,
  };
  const query = useQuery({
    queryKey: [...investigationKey(userId, scope), 'history', role, filters],
    queryFn: ({ signal }) => investigationsApi.history(scope, filters, signal),
    enabled: allowed,
    refetchInterval: (q) =>
      canPollInvestigation(q.state.error) && q.state.data?.data.items.some((i) => active(i.status))
        ? 5000
        : false,
  });
  const services = useQuery({
    queryKey: ['u', userId, 'investigation-services', scope],
    queryFn: ({ signal }) => servicesApi.list(scope, { limit: 100, signal }),
    enabled: allowed,
  });
  useInvestigationUpdates(userId, scope, allowed);
  const items = (query.data?.data.items ?? []).filter(
    (item) => canCreate || item.status === 'COMPLETED',
  );
  return (
    <div className="space-y-5">
      <PageHeader
        title="AI Investigations"
        description="Evidence-grounded local AI analysis across this environment."
      />
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-fg-secondary">
          Status
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as InvestigationStatus | 'ALL')}
            className="rounded-md border border-border-subtle bg-surface px-3 py-2 text-sm text-fg"
          >
            <option value="ALL">All statuses</option>
            {(canCreate
              ? ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']
              : ['COMPLETED']
            ).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-fg-secondary">
          Service
          <select
            value={serviceId}
            onChange={(event) => setServiceId(event.target.value)}
            className="rounded-md border border-border-subtle bg-surface px-3 py-2 text-sm text-fg"
          >
            <option value="">All services</option>
            {services.data?.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <span className="ml-auto text-xs text-fg-muted">
          {items.length} {items.length === 1 ? 'investigation' : 'investigations'}
        </span>
      </div>
      {!allowed && !workspacesQuery.isLoading ? (
        <ErrorState
          title="Access unavailable"
          description="You do not have permission to view this workspace."
        />
      ) : query.isError ? (
        <ErrorState
          description="Unable to load investigation history."
          onRetry={() => void query.refetch()}
        />
      ) : query.isLoading || !allowed ? (
        <LoadingState label="Loading investigation history" />
      ) : items.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={Sparkles}
            title="No AI investigations"
            description="Open an incident and select Investigate with AI to analyze its preserved evidence. Completed investigations appear here."
          />
          <Link
            to={scopePath(scope) + '/incidents'}
            className="mt-2 block text-center text-sm font-medium text-brand-mint hover:underline"
          >
            Go to incidents
          </Link>
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border-subtle bg-elevated/40 text-xs text-fg-muted">
              <tr>
                {['Status', 'Incident', 'Service', 'Model', 'Created', 'Duration', ''].map((h) => (
                  <th className="px-4 py-3 font-medium" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-elevated/30">
                  <td className="px-4 py-3">
                    <InvestigationBadge status={item.status} />
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium">{item.evidenceSnapshot.title}</p>
                    <p className="font-mono text-xs text-fg-muted">{item.incidentId.slice(0, 8)}</p>
                  </td>
                  <td className="px-4 py-3 text-fg-secondary">
                    {item.evidenceSnapshot.serviceName}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{item.modelName}</td>
                  <td className="px-4 py-3 text-xs text-fg-secondary">
                    {timestamp(item.createdAt)}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{duration(item.durationMs)}</td>
                  <td className="px-4 py-3">
                    <Link
                      to={investigationPath(scope, item.incidentId, item.id)}
                      className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-ai-purple hover:underline"
                    >
                      {item.status === 'COMPLETED' ? 'View result' : 'View status'}
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
