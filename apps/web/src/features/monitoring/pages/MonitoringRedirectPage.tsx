import { Navigate } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';

export default function MonitoringRedirectPage({ target }: { target: 'monitoring' | 'services' }) {
  const {
    activeWorkspaceId,
    activeProjectId,
    activeEnvironmentId,
    workspacesQuery,
    projectsQuery,
    environmentsQuery,
  } = useWorkspaceContext();

  if (workspacesQuery.isLoading || projectsQuery.isLoading || environmentsQuery.isLoading) {
    return <LoadingState label="Resolving active environment…" rows={3} />;
  }

  if (activeWorkspaceId && activeProjectId && activeEnvironmentId) {
    return (
      <Navigate
        to={`/workspaces/${activeWorkspaceId}/projects/${activeProjectId}/environments/${activeEnvironmentId}/${target}`}
        replace
      />
    );
  }

  return (
    <EmptyState
      title="Select a project environment"
      description="Create or select a workspace, project, and environment to open monitoring."
    />
  );
}
