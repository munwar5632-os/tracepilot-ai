import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Pencil, Server } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { EnvironmentsSection } from '@/features/environments/components/EnvironmentsSection';
import { projectsApi } from '@/features/projects/api/projects.api';
import { EditProjectDialog } from '@/features/projects/components/EditProjectDialog';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { PERMISSIONS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { formatDateTime } from '@/lib/utils/format';
import { useUiStore } from '@/stores/ui-store';

export default function ProjectDetailPage() {
  const { workspaceId = '', projectId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? null;
  const { selectProject, can } = useWorkspaceContext();

  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);

  const projectQuery = useQuery({
    queryKey:
      userId && workspaceId && projectId
        ? queryKeys.workspaces.project(userId, workspaceId, projectId)
        : ['project-detail', 'none'],
    queryFn: ({ signal }) =>
      projectsApi.getById(workspaceId, projectId, signal).then((res) => res.data.project),
    enabled: Boolean(userId && isVerified && workspaceId && projectId),
  });

  const archiveMutation = useMutation({
    mutationFn: () => projectsApi.archive(workspaceId, projectId),
    onSuccess: () => {
      if (userId) {
        queryClient.removeQueries({
          queryKey: queryKeys.workspaces.project(userId, workspaceId, projectId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.projects(userId, workspaceId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.detail(userId, workspaceId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.list(userId, { limit: 100 }),
        });
      }
      selectProject(null);
      pushToast({
        title: 'Project archived',
        description: 'The project has been removed from active views.',
        variant: 'success',
      });
      navigate(`/workspaces/${workspaceId}/projects`, { replace: true });
    },
    onError: (err) => {
      pushToast({
        title: 'Could not archive project',
        description: getDomainErrorMessage(err),
        variant: 'error',
      });
    },
  });

  if (projectQuery.isLoading) {
    return <LoadingState label="Loading project…" rows={4} />;
  }

  if (projectQuery.isError || !projectQuery.data) {
    return (
      <ErrorState
        title="Project unavailable"
        description={getDomainErrorMessage(
          projectQuery.error,
          'This project could not be found or has been archived.',
        )}
        onRetry={() => {
          void projectQuery.refetch();
        }}
      />
    );
  }

  const project = projectQuery.data;
  const canUpdate = can(PERMISSIONS.PROJECT_UPDATE);
  const canArchive = can(PERMISSIONS.PROJECT_ARCHIVE);

  return (
    <div className="space-y-8">
      <PageHeader
        title={project.name}
        description={project.description || 'No description provided.'}
        actions={
          <div className="flex flex-wrap gap-2">
            {canUpdate ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Edit project
              </Button>
            ) : null}
            {canArchive ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setArchiveOpen(true)}
              >
                <Archive className="h-4 w-4" aria-hidden="true" />
                Archive
              </Button>
            ) : null}
          </div>
        }
      />

      <Card className="grid grid-cols-1 gap-4 p-5 text-xs text-fg-secondary sm:grid-cols-3">
        <div>
          <span className="font-medium text-fg">Slug</span>
          <div className="mt-1 truncate font-mono">{project.slug}</div>
        </div>
        <div>
          <span className="font-medium text-fg">Created</span>
          <div className="mt-1">{formatDateTime(project.createdAt)}</div>
        </div>
        <div>
          <span className="font-medium text-fg">Last updated</span>
          <div className="mt-1">{formatDateTime(project.updatedAt)}</div>
        </div>
      </Card>

      <EnvironmentsSection workspaceId={workspaceId} projectId={projectId} />

      <Card className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-elevated text-brand-mint">
              <Server className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-fg">
                Service monitoring &amp; observability
              </h2>
              <p className="mt-0.5 text-xs text-fg-secondary">
                Register HTTP/HTTPS endpoints, inspect health checks, stream structured logs, view
                metrics, manage incidents, and run AI investigations.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/services"
              className="inline-flex h-8 items-center rounded-md bg-brand-mint px-3 text-xs font-medium text-emerald-950 transition-opacity hover:opacity-90"
            >
              Services
            </Link>
            <Link
              to="/monitoring"
              className="inline-flex h-8 items-center rounded-md border border-border-subtle bg-canvas px-3 text-xs font-medium text-fg transition-colors hover:bg-elevated"
            >
              Monitoring
            </Link>
            <Link
              to="/logs"
              className="inline-flex h-8 items-center rounded-md border border-border-subtle bg-canvas px-3 text-xs font-medium text-fg transition-colors hover:bg-elevated"
            >
              Live Logs
            </Link>
            <Link
              to="/metrics"
              className="inline-flex h-8 items-center rounded-md border border-border-subtle bg-canvas px-3 text-xs font-medium text-fg transition-colors hover:bg-elevated"
            >
              Metrics
            </Link>
            <Link
              to="/incidents"
              className="inline-flex h-8 items-center rounded-md border border-border-subtle bg-canvas px-3 text-xs font-medium text-fg transition-colors hover:bg-elevated"
            >
              Incidents
            </Link>
          </div>
        </div>
      </Card>

      <EditProjectDialog
        workspaceId={workspaceId}
        project={project}
        open={editOpen}
        onOpenChange={setEditOpen}
      />

      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={`Archive "${project.name}"?`}
        description="Archived projects and their environments are removed from active views and cannot be restored from the console."
        confirmLabel="Archive project"
        destructive
        onConfirm={() => {
          archiveMutation.mutate();
        }}
      />
    </div>
  );
}
