import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Archive } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { PermissionDenied } from '@/components/feedback/PermissionDenied';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { workspacesApi } from '@/features/workspaces/api/workspaces.api';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import {
  workspaceNameSchema,
  type WorkspaceNameValues,
} from '@/features/workspaces/schemas/workspace.schemas';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { hasPermission, PERMISSIONS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { formatDateTime } from '@/lib/utils/format';
import { useUiStore } from '@/stores/ui-store';

export default function WorkspaceSettingsPage() {
  const { workspaceId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? null;
  const { workspaces, selectWorkspace } = useWorkspaceContext();

  const [saveError, setSaveError] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);

  const detailQuery = useQuery({
    queryKey:
      userId && workspaceId
        ? queryKeys.workspaces.detail(userId, workspaceId)
        : ['workspace-settings', 'none'],
    queryFn: ({ signal }) =>
      workspacesApi.getById(workspaceId, signal).then((res) => res.data.workspace),
    enabled: Boolean(userId && isVerified && workspaceId),
  });

  const form = useForm<WorkspaceNameValues>({
    resolver: zodResolver(workspaceNameSchema),
    defaultValues: { name: '' },
  });

  useEffect(() => {
    if (detailQuery.data) {
      form.reset({ name: detailQuery.data.name });
    }
  }, [detailQuery.data, form]);

  const updateMutation = useMutation({
    mutationFn: (values: WorkspaceNameValues) =>
      workspacesApi.update(workspaceId, { name: values.name }).then((res) => res.data.workspace),
    onSuccess: (updated) => {
      if (userId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.root(userId) });
      }
      setSaveError(null);
      form.reset({ name: updated.name });
      pushToast({
        title: 'Workspace updated',
        description: `Renamed to ${updated.name}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setSaveError(getDomainErrorMessage(err, 'Unable to update workspace settings.'));
    },
  });

  const archiveMutation = useMutation({
    mutationFn: () => workspacesApi.archive(workspaceId),
    onSuccess: () => {
      const remaining = workspaces.filter((ws) => ws.id !== workspaceId);
      if (userId) {
        queryClient.removeQueries({
          queryKey: ['u', userId, 'workspaces', workspaceId],
        });
        void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.root(userId) });
      }
      const nextWorkspace = remaining[0] ?? null;
      selectWorkspace(nextWorkspace?.id ?? null);
      pushToast({
        title: 'Workspace archived',
        description: nextWorkspace
          ? `Switched to ${nextWorkspace.name}.`
          : 'The workspace has been archived.',
        variant: 'success',
      });
      navigate(nextWorkspace ? `/workspaces/${nextWorkspace.id}` : '/workspaces', {
        replace: true,
      });
    },
    onError: (err) => {
      pushToast({
        title: 'Unable to archive workspace',
        description: getDomainErrorMessage(err),
        variant: 'error',
      });
    },
  });

  if (detailQuery.isLoading) {
    return <LoadingState label="Loading workspace settings…" rows={3} />;
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <ErrorState
        title="Workspace unavailable"
        description={getDomainErrorMessage(detailQuery.error)}
        onRetry={() => {
          void detailQuery.refetch();
        }}
      />
    );
  }

  const ws = detailQuery.data;
  if (!hasPermission(ws.role, PERMISSIONS.WORKSPACE_UPDATE)) {
    return (
      <PermissionDenied
        title="Admin access required"
        description="Only workspace Admins can update settings or archive this workspace."
      />
    );
  }

  const handleSave = form.handleSubmit((values) => {
    setSaveError(null);
    updateMutation.mutate(values);
  });

  return (
    <div className="max-w-3xl space-y-8">
      <PageHeader title="Workspace settings" description={`Manage configuration for ${ws.name}.`} />

      <Card>
        <CardHeader>
          <CardTitle>General</CardTitle>
          <CardDescription>Update the display name shown across your team console.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            {saveError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-status-critical/35 bg-status-critical/10 px-3 py-2 text-[13px] text-fg"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
                  aria-hidden="true"
                />
                <span>{saveError}</span>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="workspace-settings-name">Workspace name</Label>
              <Input
                id="workspace-settings-name"
                aria-invalid={Boolean(form.formState.errors.name)}
                {...form.register('name')}
              />
              {form.formState.errors.name ? (
                <p className="text-xs text-status-critical">{form.formState.errors.name.message}</p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-md border border-border-subtle bg-canvas/60 p-3 text-xs text-fg-secondary sm:grid-cols-2">
              <div>
                <span className="font-medium text-fg">Identifier</span>
                <div className="mt-0.5 font-mono">{ws.slug}</div>
              </div>
              <div>
                <span className="font-medium text-fg">Last updated</span>
                <div className="mt-0.5">{formatDateTime(ws.updatedAt)}</div>
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={updateMutation.isPending || !form.formState.isDirty}>
                {updateMutation.isPending ? (
                  <>
                    <Spinner className="h-3.5 w-3.5" />
                    Saving…
                  </>
                ) : (
                  'Save changes'
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="border-status-critical/35">
        <CardHeader>
          <CardTitle className="text-status-critical">Archive workspace</CardTitle>
          <CardDescription>
            Archiving removes this workspace, its projects, and member access from active views.
            This action cannot be undone from the console.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-fg-secondary">
            Historical workspace activity records remain preserved by the server.
          </p>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={archiveMutation.isPending}
            onClick={() => setArchiveOpen(true)}
          >
            <Archive className="h-4 w-4" aria-hidden="true" />
            Archive workspace
          </Button>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={`Archive "${ws.name}"?`}
        description="Members will immediately lose access to this workspace and all of its projects and environments. You cannot unarchive it from the console."
        confirmLabel="Archive workspace"
        destructive
        onConfirm={() => {
          archiveMutation.mutate();
        }}
      />
    </div>
  );
}
