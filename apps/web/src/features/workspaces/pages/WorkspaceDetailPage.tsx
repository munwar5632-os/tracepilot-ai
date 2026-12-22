import { useQuery } from '@tanstack/react-query';
import { ArrowRight, FolderKanban, Plus, Settings, ShieldCheck, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { PageHeader } from '@/components/layout/PageHeader';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { projectsApi } from '@/features/projects/api/projects.api';
import { CreateProjectDialog } from '@/features/projects/components/CreateProjectDialog';
import { workspacesApi } from '@/features/workspaces/api/workspaces.api';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import {
  getRoleBadgeClass,
  hasPermission,
  PERMISSIONS,
  ROLE_LABELS,
} from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { formatDate, formatRelativeTime, pluralize } from '@/lib/utils/format';
import { cn } from '@/lib/utils';

export default function WorkspaceDetailPage() {
  const { workspaceId = '' } = useParams();
  const navigate = useNavigate();
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? null;
  const { selectProject } = useWorkspaceContext();
  const [createProjectOpen, setCreateProjectOpen] = useState(false);

  const detailQuery = useQuery({
    queryKey:
      userId && workspaceId
        ? queryKeys.workspaces.detail(userId, workspaceId)
        : ['workspace', 'none'],
    queryFn: ({ signal }) =>
      workspacesApi.getById(workspaceId, signal).then((res) => res.data.workspace),
    enabled: Boolean(userId && isVerified && workspaceId),
  });

  const projectsQuery = useQuery({
    queryKey:
      userId && workspaceId
        ? queryKeys.workspaces.projectList(userId, workspaceId, { limit: 6 })
        : ['projects', 'none'],
    queryFn: ({ signal }) =>
      projectsApi.list(workspaceId, { limit: 6, signal }).then((res) => res.data),
    enabled: Boolean(userId && isVerified && workspaceId && detailQuery.isSuccess),
  });

  if (detailQuery.isLoading) {
    return <LoadingState label="Loading workspace…" rows={4} />;
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <ErrorState
        title="Workspace unavailable"
        description={getDomainErrorMessage(
          detailQuery.error,
          'This workspace could not be found or you no longer have access.',
        )}
        onRetry={() => {
          void detailQuery.refetch();
        }}
      />
    );
  }

  const ws = detailQuery.data;
  const canCreateProject = hasPermission(ws.role, PERMISSIONS.PROJECT_CREATE);
  const canUpdate = hasPermission(ws.role, PERMISSIONS.WORKSPACE_UPDATE);
  const canReadAudit = hasPermission(ws.role, PERMISSIONS.AUDIT_LOG_READ);
  const projects = projectsQuery.data ?? [];

  return (
    <div className="space-y-8">
      <PageHeader
        title={ws.name}
        description={`Slug: ${ws.slug} · Created ${formatDate(ws.createdAt)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {canUpdate ? (
              <Link
                to={`/workspaces/${ws.id}/settings`}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                <Settings className="h-4 w-4" aria-hidden="true" />
                Settings
              </Link>
            ) : null}
            {canCreateProject ? (
              <Button type="button" size="sm" onClick={() => setCreateProjectOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create project
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
            <span>Projects</span>
            <FolderKanban className="h-4 w-4 text-fg-muted" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-fg">{ws.projectCount}</div>
          <Link
            to={`/workspaces/${ws.id}/projects`}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-mint hover:opacity-80"
          >
            Manage projects
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
            <span>Members</span>
            <Users className="h-4 w-4 text-fg-muted" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-fg">{ws.memberCount}</div>
          <Link
            to={`/workspaces/${ws.id}/members`}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-mint hover:opacity-80"
          >
            View team
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
            <span>Your role</span>
            <ShieldCheck className="h-4 w-4 text-fg-muted" aria-hidden="true" />
          </div>
          <div className="mt-2">
            <span
              className={cn(
                'inline-flex rounded-md border px-2.5 py-1 text-sm font-semibold',
                getRoleBadgeClass(ws.role),
              )}
            >
              {ROLE_LABELS[ws.role]}
            </span>
          </div>
          {canReadAudit ? (
            <Link
              to={`/workspaces/${ws.id}/audit-logs`}
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-mint hover:opacity-80"
            >
              Audit logs
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          ) : (
            <p className="mt-2 text-xs text-fg-muted">Scoped workspace permissions</p>
          )}
        </Card>
      </div>

      <section className="space-y-4">
        <SectionHeader
          title="Projects"
          actions={
            projects.length > 0 ? (
              <Link
                to={`/workspaces/${ws.id}/projects`}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-mint hover:opacity-80"
              >
                View all
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null
          }
        />

        {projectsQuery.isLoading ? (
          <LoadingState label="Loading projects…" rows={2} />
        ) : projects.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="Create your first project"
            description={
              canCreateProject
                ? 'Organize your application and its environments in one workspace.'
                : 'No projects exist in this workspace yet.'
            }
            action={
              canCreateProject ? (
                <Button type="button" onClick={() => setCreateProjectOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Create project
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <Card key={project.id} className="flex flex-col justify-between">
                <CardHeader>
                  <CardTitle className="truncate">{project.name}</CardTitle>
                  <CardDescription className="line-clamp-2 min-h-[2.5rem]">
                    {project.description || 'No description provided.'}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex items-center justify-between border-t border-border-subtle pt-3 text-xs text-fg-secondary">
                  <span>{pluralize(project.environmentCount, 'environment')}</span>
                  <Link
                    to={`/workspaces/${ws.id}/projects/${project.id}`}
                    onClick={() => selectProject(project.id)}
                    className="font-medium text-brand-mint hover:opacity-80"
                  >
                    Updated {formatRelativeTime(project.updatedAt)}
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <CreateProjectDialog
        workspaceId={ws.id}
        open={createProjectOpen}
        onOpenChange={setCreateProjectOpen}
        onCreated={(project) => {
          selectProject(project.id);
          navigate(`/workspaces/${ws.id}/projects/${project.id}`);
        }}
      />
    </div>
  );
}
