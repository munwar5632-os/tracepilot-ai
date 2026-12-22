import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { environmentsApi } from '@/features/environments/api/environments.api';
import { EnvironmentFormDialog } from '@/features/environments/components/EnvironmentFormDialog';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { PERMISSIONS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import {
  ENVIRONMENT_TYPE_LABELS,
  formatDate,
  getEnvironmentBadgeClass,
  getEnvironmentDotClass,
} from '@/lib/utils/format';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui-store';
import type { EnvironmentDto } from '@/types/domain';

interface EnvironmentsSectionProps {
  workspaceId: string;
  projectId: string;
}

export function EnvironmentsSection({ workspaceId, projectId }: EnvironmentsSectionProps) {
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? null;
  const { activeEnvironmentId, selectEnvironment, can } = useWorkspaceContext();

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<EnvironmentDto | null>(null);
  const [deleting, setDeleting] = useState<EnvironmentDto | null>(null);

  const canCreate = can(PERMISSIONS.ENVIRONMENT_CREATE);
  const canUpdate = can(PERMISSIONS.ENVIRONMENT_UPDATE);
  const canDelete = can(PERMISSIONS.ENVIRONMENT_DELETE);

  const query = useQuery({
    queryKey:
      userId && workspaceId && projectId
        ? queryKeys.workspaces.environmentList(userId, workspaceId, projectId, { limit: 100 })
        : ['environments', 'none'],
    queryFn: ({ signal }) =>
      environmentsApi.list(workspaceId, projectId, { limit: 100, signal }).then((res) => res.data),
    enabled: Boolean(userId && isVerified && workspaceId && projectId),
  });

  const deleteMutation = useMutation({
    mutationFn: (environmentId: string) =>
      environmentsApi.remove(workspaceId, projectId, environmentId),
    onSuccess: (_res, environmentId) => {
      if (userId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.environments(userId, workspaceId, projectId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.project(userId, workspaceId, projectId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.projects(userId, workspaceId),
        });
      }
      if (activeEnvironmentId === environmentId) {
        selectEnvironment(null);
      }
      pushToast({
        title: 'Environment deleted',
        description: 'The environment has been removed from this project.',
        variant: 'success',
      });
      setDeleting(null);
    },
    onError: (err) => {
      pushToast({
        title: 'Could not delete environment',
        description: getDomainErrorMessage(err),
        variant: 'error',
      });
      setDeleting(null);
    },
  });

  const environments = query.data ?? [];
  const isOnlyOne = environments.length <= 1;

  return (
    <section className="space-y-4">
      <SectionHeader
        title="Environments"
        description="Manage deployment environments scoped to this project."
        actions={
          canCreate ? (
            <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add environment
            </Button>
          ) : null
        }
      />

      {query.isLoading ? (
        <LoadingState label="Loading environments…" rows={3} />
      ) : query.isError ? (
        <ErrorState
          title="Could not load environments"
          description={getDomainErrorMessage(query.error)}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : environments.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="No environments found"
          description="Add an environment to organize this project's deployment targets."
          action={
            canCreate ? (
              <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add environment
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="border-b border-border-subtle bg-elevated/50 text-xs font-medium text-fg-secondary">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {environments.map((env) => {
                  const isActive = env.id === activeEnvironmentId;
                  return (
                    <tr
                      key={env.id}
                      className="transition-colors duration-100 hover:bg-elevated/35"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={cn(
                              'h-2 w-2 shrink-0 rounded-full',
                              getEnvironmentDotClass(env.type),
                            )}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-medium text-fg">{env.name}</span>
                              {isActive ? (
                                <span className="rounded border border-brand-mint/35 bg-brand-mint/12 px-1.5 py-0.5 text-[10px] font-medium text-brand-mint">
                                  Selected
                                </span>
                              ) : null}
                            </div>
                            <div className="truncate font-mono text-xs text-fg-muted">
                              {env.slug}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium',
                            getEnvironmentBadgeClass(env.type),
                          )}
                        >
                          {ENVIRONMENT_TYPE_LABELS[env.type]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-fg-secondary">
                        {formatDate(env.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-xs text-fg-secondary">
                        {formatDate(env.updatedAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {!isActive ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => selectEnvironment(env.id)}
                            >
                              Select
                            </Button>
                          ) : null}
                          {canUpdate ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Edit ${env.name}`}
                              onClick={() => setEditing(env)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          {canDelete ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Delete ${env.name}`}
                              disabled={isOnlyOne}
                              title={
                                isOnlyOne
                                  ? 'At least one environment must remain in this project.'
                                  : `Delete ${env.name}`
                              }
                              onClick={() => setDeleting(env)}
                              className="text-status-critical hover:text-status-critical"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <EnvironmentFormDialog
        workspaceId={workspaceId}
        projectId={projectId}
        open={createOpen}
        onOpenChange={setCreateOpen}
      />

      <EnvironmentFormDialog
        workspaceId={workspaceId}
        projectId={projectId}
        environment={editing}
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Delete "${deleting?.name ?? ''}"?`}
        description="This permanently removes the environment from this project. Projects must keep at least one environment."
        confirmLabel="Delete environment"
        destructive
        onConfirm={() => {
          if (deleting) {
            deleteMutation.mutate(deleting.id);
          }
        }}
      />
    </section>
  );
}
