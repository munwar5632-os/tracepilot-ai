import { Navigate } from 'react-router-dom';
import { LoadingState } from '@/components/feedback/LoadingState';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';

export default function AssistantRedirectPage() {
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
        <LoadingState label="Opening AI Assistant…" rows={3} />
      </div>
    );
  }

  if (activeWorkspaceId && activeProjectId && activeEnvironmentId) {
    return (
      <Navigate
        to={`/workspaces/${activeWorkspaceId}/projects/${activeProjectId}/environments/${activeEnvironmentId}/assistant`}
        replace
      />
    );
  }

  if (activeWorkspaceId) {
    return <Navigate to={`/workspaces/${activeWorkspaceId}/projects`} replace />;
  }

  return <Navigate to="/workspaces" replace />;
}
