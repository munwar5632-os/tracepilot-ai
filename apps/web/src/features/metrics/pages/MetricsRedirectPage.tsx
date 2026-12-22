import { Navigate } from 'react-router-dom';
import { LoadingState } from '@/components/feedback/LoadingState';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';

export default function MetricsRedirectPage() {
  const {
    activeWorkspaceId,
    activeProjectId,
    activeEnvironmentId,
    workspacesQuery,
    projectsQuery,
    environmentsQuery,
  } = useWorkspaceContext();

  if (workspacesQuery.isLoading || projectsQuery.isLoading || environmentsQuery.isLoading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <LoadingState label="Opening metrics…" rows={3} />
      </div>
    );
  }

  if (activeWorkspaceId && activeProjectId && activeEnvironmentId) {
    return (
      <Navigate
        to={`/workspaces/${activeWorkspaceId}/projects/${activeProjectId}/environments/${activeEnvironmentId}/metrics`}
        replace
      />
    );
  }

  if (activeWorkspaceId) {
    return <Navigate to={`/workspaces/${activeWorkspaceId}/projects`} replace />;
  }

  return <Navigate to="/workspaces" replace />;
}
