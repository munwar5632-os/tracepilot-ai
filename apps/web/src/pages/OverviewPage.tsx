import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  FolderKanban,
  Globe,
  Layers,
  Plus,
  Settings,
  Shield,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { PageHeader } from '@/components/layout/PageHeader';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { auditApi } from '@/features/audit/api/audit.api';
import { formatAuditAction } from '@/features/audit/utils/audit-format';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { CreateProjectDialog } from '@/features/projects/components/CreateProjectDialog';
import { CreateWorkspaceDialog } from '@/features/workspaces/components/CreateWorkspaceDialog';
import { workspacesApi } from '@/features/workspaces/api/workspaces.api';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { getRoleBadgeClass, PERMISSIONS, ROLE_LABELS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { formatRelativeTime, pluralize } from '@/lib/utils/format';
import { cn } from '@/lib/utils';

export default function OverviewPage() {
  const navigate = useNavigate();
  const { user, isVerified } = useAuth();
  const firstName = user?.fullName.trim().split(/\s+/)[0] || '';
  const {
    userId,
    workspaces,
    workspacesQuery,
    activeWorkspace,
    activeWorkspaceId,
    activeRole,
    projects,
    projectsQuery,
    activeProject,
    environments,
    selectWorkspace,
    selectProject,
    can,
  } = useWorkspaceContext();

  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);

  const canCreateProject = can(PERMISSIONS.PROJECT_CREATE);
  const canManageSettings = can(PERMISSIONS.WORKSPACE_UPDATE);
  const canReadAudit = can(PERMISSIONS.AUDIT_LOG_READ);

  // Accurate workspace aggregates from GET /workspaces/:id (no N+1 requests).
  const detailQuery = useQuery({
    queryKey:
      userId && activeWorkspaceId
        ? queryKeys.workspaces.detail(userId, activeWorkspaceId)
        : ['workspace-detail', 'none'],
    queryFn: ({ signal }) =>
      workspacesApi.getById(activeWorkspaceId!, signal).then((res) => res.data.workspace),
    enabled: Boolean(userId && isVerified && activeWorkspaceId),
  });

  // Only request admin audit events when the current role grants AUDIT_LOG_READ.
  const recentAuditQuery = useQuery({
    queryKey:
      userId && activeWorkspaceId
        ? queryKeys.workspaces.auditLogList(userId, activeWorkspaceId, { limit: 5 })
        : ['audit-recent', 'none'],
    queryFn: ({ signal }) =>
      auditApi.listForWorkspace(activeWorkspaceId!, { limit: 5, signal }).then((res) => res.data),
    enabled: Boolean(userId && isVerified && activeWorkspaceId && canReadAudit),
  });

  const detail = detailQuery.data;
  const recentProjects = projects.slice(0, 6);
  const recentLogs = recentAuditQuery.data ?? [];

  if (workspacesQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-72" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="space-y-2 p-5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-7 w-16" />
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (workspacesQuery.isError) {
    return (
      <ErrorState
        title="Unable to load workspaces"
        description={getDomainErrorMessage(workspacesQuery.error)}
        onRetry={() => {
          void workspacesQuery.refetch();
        }}
      />
    );
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title={firstName ? `Welcome back, ${firstName}` : 'Overview'}
        description={
          activeWorkspace
            ? `Active workspace: ${activeWorkspace.name}`
            : 'Create a workspace to organize your projects, environments, and team.'
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {activeWorkspace && canManageSettings ? (
              <Link
                to={`/workspaces/${activeWorkspace.id}/settings`}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                <Settings className="h-4 w-4" aria-hidden="true" />
                Workspace settings
              </Link>
            ) : null}
            {activeWorkspace && canCreateProject ? (
              <Button type="button" size="sm" onClick={() => setCreateProjectOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create project
              </Button>
            ) : !activeWorkspace ? (
              <Button type="button" size="sm" onClick={() => setCreateWorkspaceOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create workspace
              </Button>
            ) : null}
          </div>
        }
      />

      {workspaces.length === 0 || !activeWorkspace ? (
        <EmptyState
          icon={Layers}
          title="Create your first workspace"
          description="Workspaces keep projects, environments, members, and activity logs isolated per team."
          action={
            <Button type="button" onClick={() => setCreateWorkspaceOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create workspace
            </Button>
          }
        />
      ) : (
        <>
          {/* Real Workspace Summary Metrics */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
                <span>Projects</span>
                <FolderKanban className="h-4 w-4 text-fg-muted" aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-fg">
                {detail ? detail.projectCount : activeWorkspace.projectCount}
              </div>
              <p className="mt-1 text-xs text-fg-muted">Active in {activeWorkspace.name}</p>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
                <span>Team members</span>
                <Users className="h-4 w-4 text-fg-muted" aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-fg">
                {detail ? detail.memberCount : '—'}
              </div>
              <p className="mt-1 text-xs text-fg-muted">People with workspace access</p>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
                <span>Environments</span>
                <Globe className="h-4 w-4 text-fg-muted" aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-fg">
                {activeProject ? environments.length : 0}
              </div>
              <p className="mt-1 truncate text-xs text-fg-muted">
                {activeProject ? `In ${activeProject.name}` : 'Select or create a project'}
              </p>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
                <span>Your role</span>
                <ShieldCheck className="h-4 w-4 text-fg-muted" aria-hidden="true" />
              </div>
              <div className="mt-2">
                {activeRole ? (
                  <span
                    className={cn(
                      'inline-flex items-center rounded-md border px-2.5 py-1 text-sm font-semibold',
                      getRoleBadgeClass(activeRole),
                    )}
                  >
                    {ROLE_LABELS[activeRole]}
                  </span>
                ) : (
                  <span className="text-2xl font-semibold text-fg">—</span>
                )}
              </div>
              <p className="mt-1 text-xs text-fg-muted">Workspace access level</p>
            </Card>
          </div>

          {/* Main Grid: Projects + Quick Actions / Recent Activity */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.6fr_1fr]">
            <section className="space-y-4">
              <SectionHeader
                title="Projects"
                description={
                  projects.length > 0
                    ? `Applications organized under ${activeWorkspace.name}.`
                    : 'Organize your applications and environments.'
                }
                actions={
                  projects.length > 0 ? (
                    <Link
                      to={`/workspaces/${activeWorkspace.id}/projects`}
                      className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-mint transition-opacity duration-150 hover:opacity-80"
                    >
                      View all
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  ) : null
                }
              />

              {projectsQuery.isLoading ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {Array.from({ length: 2 }).map((_, i) => (
                    <Card key={i} className="space-y-2 p-5">
                      <Skeleton className="h-5 w-40" />
                      <Skeleton className="h-4 w-full" />
                    </Card>
                  ))}
                </div>
              ) : projectsQuery.isError ? (
                <ErrorState
                  title="Could not load projects"
                  description={getDomainErrorMessage(projectsQuery.error)}
                  onRetry={() => {
                    void projectsQuery.refetch();
                  }}
                />
              ) : recentProjects.length === 0 ? (
                <EmptyState
                  icon={FolderKanban}
                  title="Create your first project"
                  description={
                    canCreateProject
                      ? 'Organize your application and its environments in one workspace.'
                      : 'No projects have been added to this workspace yet. Ask an Admin or Developer to create one.'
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
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {recentProjects.map((project) => (
                    <Card
                      key={project.id}
                      className="flex flex-col justify-between transition-colors duration-150 hover:border-border-strong"
                    >
                      <CardHeader>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-elevated text-brand-mint">
                            <FolderKanban className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <span className="text-xs text-fg-muted">
                            {formatRelativeTime(project.updatedAt)}
                          </span>
                        </div>
                        <CardTitle className="mt-2 truncate">{project.name}</CardTitle>
                        <CardDescription className="line-clamp-2 min-h-[2.5rem]">
                          {project.description || 'No description provided.'}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="flex items-center justify-between border-t border-border-subtle pt-3 text-xs text-fg-secondary">
                        <span>{pluralize(project.environmentCount, 'environment')}</span>
                        <Link
                          to={`/workspaces/${activeWorkspace.id}/projects/${project.id}`}
                          onClick={() => selectProject(project.id)}
                          className="inline-flex items-center gap-1 font-medium text-brand-mint transition-opacity duration-150 hover:opacity-80"
                        >
                          Open
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </section>

            {/* Right Column: Quick Actions + Admin Recent Activity */}
            <div className="space-y-6">
              <section className="space-y-3">
                <SectionHeader title="Quick actions" />
                <Card className="divide-y divide-border-subtle p-1">
                  {canCreateProject ? (
                    <button
                      type="button"
                      onClick={() => setCreateProjectOpen(true)}
                      className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2.5 text-left text-sm text-fg transition-colors hover:bg-elevated"
                    >
                      <span className="flex items-center gap-2.5">
                        <Plus className="h-4 w-4 text-brand-mint" aria-hidden="true" />
                        Create project
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
                    </button>
                  ) : null}
                  <Link
                    to={`/workspaces/${activeWorkspace.id}/members`}
                    className="flex items-center justify-between rounded-md px-3 py-2.5 text-sm text-fg transition-colors hover:bg-elevated"
                  >
                    <span className="flex items-center gap-2.5">
                      <Users className="h-4 w-4 text-fg-muted" aria-hidden="true" />
                      {can(PERMISSIONS.MEMBER_ADD) ? 'Manage members' : 'View members'}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
                  </Link>
                  {canManageSettings ? (
                    <Link
                      to={`/workspaces/${activeWorkspace.id}/settings`}
                      className="flex items-center justify-between rounded-md px-3 py-2.5 text-sm text-fg transition-colors hover:bg-elevated"
                    >
                      <span className="flex items-center gap-2.5">
                        <Settings className="h-4 w-4 text-fg-muted" aria-hidden="true" />
                        Workspace settings
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
                    </Link>
                  ) : null}
                  <Link
                    to="/settings/security"
                    className="flex items-center justify-between rounded-md px-3 py-2.5 text-sm text-fg transition-colors hover:bg-elevated"
                  >
                    <span className="flex items-center gap-2.5">
                      <Shield className="h-4 w-4 text-fg-muted" aria-hidden="true" />
                      Account security
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/system-status"
                    className="flex items-center justify-between rounded-md px-3 py-2.5 text-sm text-fg transition-colors hover:bg-elevated"
                  >
                    <span className="flex items-center gap-2.5">
                      <Activity className="h-4 w-4 text-fg-muted" aria-hidden="true" />
                      System status
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
                  </Link>
                </Card>
              </section>

              {canReadAudit ? (
                <section className="space-y-3">
                  <SectionHeader
                    title="Recent activity"
                    actions={
                      <Link
                        to={`/workspaces/${activeWorkspace.id}/audit-logs`}
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-mint transition-opacity duration-150 hover:opacity-80"
                      >
                        Audit logs
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    }
                  />
                  <Card className="p-3">
                    {recentAuditQuery.isLoading ? (
                      <div className="space-y-2 p-2">
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-4/5" />
                      </div>
                    ) : recentLogs.length === 0 ? (
                      <p className="p-2 text-xs text-fg-secondary">No recent workspace activity.</p>
                    ) : (
                      <ul className="divide-y divide-border-subtle">
                        {recentLogs.map((entry) => (
                          <li
                            key={entry.id}
                            className="flex items-start justify-between gap-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-medium text-fg">
                                {formatAuditAction(entry.action)}
                              </p>
                              <p className="truncate text-xs text-fg-muted">
                                {entry.actor?.fullName ?? 'System'}
                              </p>
                            </div>
                            <span className="shrink-0 text-xs text-fg-muted">
                              {formatRelativeTime(entry.createdAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                </section>
              ) : null}
            </div>
          </div>
        </>
      )}

      {activeWorkspaceId ? (
        <CreateProjectDialog
          workspaceId={activeWorkspaceId}
          open={createProjectOpen}
          onOpenChange={setCreateProjectOpen}
          onCreated={(project) => {
            selectProject(project.id);
            navigate(`/workspaces/${activeWorkspaceId}/projects/${project.id}`);
          }}
        />
      ) : null}

      <CreateWorkspaceDialog
        open={createWorkspaceOpen}
        onOpenChange={setCreateWorkspaceOpen}
        onCreated={(ws) => {
          selectWorkspace(ws.id);
          navigate(`/workspaces/${ws.id}`);
        }}
      />
    </div>
  );
}
