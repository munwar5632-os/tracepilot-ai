import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowRight, FolderKanban, MoreHorizontal, Pencil, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { SearchInput } from '@/components/forms/SearchInput';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { projectsApi } from '@/features/projects/api/projects.api';
import { CreateProjectDialog } from '@/features/projects/components/CreateProjectDialog';
import { EditProjectDialog } from '@/features/projects/components/EditProjectDialog';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { PERMISSIONS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { formatRelativeTime, pluralize } from '@/lib/utils/format';
import { useUiStore } from '@/stores/ui-store';
import type { ProjectDto } from '@/types/domain';

export default function ProjectsPage() {
  const { workspaceId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? null;
  const { activeWorkspace, activeProjectId, selectProject, can } = useWorkspaceContext();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectDto | null>(null);
  const [archiving, setArchiving] = useState<ProjectDto | null>(null);

  const currentCursor = cursorStack[cursorStack.length - 1] ?? null;

  useEffect(() => {
    setCursorStack([null]);
  }, [workspaceId, debouncedSearch]);

  const query = useQuery({
    queryKey:
      userId && workspaceId
        ? queryKeys.workspaces.projectList(userId, workspaceId, {
            limit: 12,
            cursor: currentCursor,
            search: debouncedSearch,
          })
        : ['projects', 'none'],
    queryFn: ({ signal }) =>
      projectsApi.list(workspaceId, {
        limit: 12,
        cursor: currentCursor,
        search: debouncedSearch || undefined,
        signal,
      }),
    enabled: Boolean(userId && isVerified && workspaceId),
  });

  const archiveMutation = useMutation({
    mutationFn: (projectId: string) => projectsApi.archive(workspaceId, projectId),
    onSuccess: (_res, projectId) => {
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
      if (activeProjectId === projectId) {
        selectProject(null);
      }
      pushToast({
        title: 'Project archived',
        description: 'The project has been removed from active views.',
        variant: 'success',
      });
      setArchiving(null);
    },
    onError: (err) => {
      pushToast({
        title: 'Could not archive project',
        description: getDomainErrorMessage(err),
        variant: 'error',
      });
    },
  });

  const canCreate = can(PERMISSIONS.PROJECT_CREATE);
  const canUpdate = can(PERMISSIONS.PROJECT_UPDATE);
  const canArchive = can(PERMISSIONS.PROJECT_ARCHIVE);
  const projects = query.data?.data ?? [];
  const pagination = query.data?.pagination;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description={
          activeWorkspace
            ? `Applications and environments in ${activeWorkspace.name}.`
            : 'Manage projects and environments in this workspace.'
        }
        actions={
          canCreate ? (
            <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create project
            </Button>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search projects…"
          className="w-full sm:w-72"
        />
        {debouncedSearch ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setSearch('')}>
            Clear filters
          </Button>
        ) : null}
      </div>

      {query.isLoading ? (
        <LoadingState label="Loading projects…" rows={4} />
      ) : query.isError ? (
        <ErrorState
          title="Could not load projects"
          description={getDomainErrorMessage(query.error)}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title={debouncedSearch ? 'No matching projects' : 'Create your first project'}
          description={
            debouncedSearch
              ? 'Try a different search term or clear the filter.'
              : canCreate
                ? 'Organize your application and its environments in one workspace.'
                : 'No projects have been created in this workspace yet.'
          }
          action={
            debouncedSearch ? (
              <Button type="button" variant="outline" onClick={() => setSearch('')}>
                Clear filters
              </Button>
            ) : canCreate ? (
              <Button type="button" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create project
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {projects.map((project) => (
              <Card
                key={project.id}
                className="flex flex-col justify-between transition-colors duration-150 hover:border-border-strong"
              >
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-elevated text-brand-mint">
                      <FolderKanban className="h-4 w-4" aria-hidden="true" />
                    </div>
                    {canUpdate || canArchive ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Actions for ${project.name}`}
                          >
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {canUpdate ? (
                            <DropdownMenuItem onSelect={() => setEditing(project)}>
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit project
                            </DropdownMenuItem>
                          ) : null}
                          {canArchive ? (
                            <DropdownMenuItem
                              onSelect={() => setArchiving(project)}
                              className="text-status-critical focus:text-status-critical"
                            >
                              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                              Archive project
                            </DropdownMenuItem>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </div>
                  <CardTitle className="mt-2 truncate">{project.name}</CardTitle>
                  <CardDescription className="truncate font-mono text-xs">
                    {project.slug}
                  </CardDescription>
                  <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-[13px] text-fg-secondary">
                    {project.description || 'No description provided.'}
                  </p>
                </CardHeader>
                <CardContent className="flex items-center justify-between border-t border-border-subtle pt-3 text-xs text-fg-secondary">
                  <span>
                    {pluralize(project.environmentCount, 'environment')} · Updated{' '}
                    {formatRelativeTime(project.updatedAt)}
                  </span>
                  <Link
                    to={`/workspaces/${workspaceId}/projects/${project.id}`}
                    onClick={() => selectProject(project.id)}
                    className="inline-flex shrink-0 items-center gap-1 font-medium text-brand-mint hover:opacity-80"
                  >
                    Open
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>

          {cursorStack.length > 1 || pagination?.hasMore ? (
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={cursorStack.length <= 1}
                onClick={() => setCursorStack((prev) => prev.slice(0, -1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!pagination?.hasMore || !pagination?.nextCursor}
                onClick={() => {
                  if (pagination?.nextCursor) {
                    setCursorStack((prev) => [...prev, pagination.nextCursor]);
                  }
                }}
              >
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}

      <CreateProjectDialog
        workspaceId={workspaceId}
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(project) => {
          selectProject(project.id);
          navigate(`/workspaces/${workspaceId}/projects/${project.id}`);
        }}
      />

      <EditProjectDialog
        workspaceId={workspaceId}
        project={editing}
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(archiving)}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
        title={`Archive "${archiving?.name ?? ''}"?`}
        description="Archived projects and their environments are removed from active views and cannot be restored from the console."
        confirmLabel="Archive project"
        destructive
        onConfirm={() => {
          if (archiving) {
            archiveMutation.mutate(archiving.id);
          }
        }}
      />
    </div>
  );
}
