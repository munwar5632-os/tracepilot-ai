import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { workspacesApi } from '@/features/workspaces/api/workspaces.api';
import {
  workspaceNameSchema,
  type WorkspaceNameValues,
} from '@/features/workspaces/schemas/workspace.schemas';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { queryKeys } from '@/lib/query/query-client';
import { useUiStore } from '@/stores/ui-store';
import type { WorkspaceDetailDto } from '@/types/domain';

interface CreateWorkspaceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (workspace: WorkspaceDetailDto) => void;
}

export function CreateWorkspaceDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateWorkspaceDialogProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<WorkspaceNameValues>({
    resolver: zodResolver(workspaceNameSchema),
    defaultValues: { name: '' },
  });

  useEffect(() => {
    if (open) {
      form.reset({ name: '' });
      setFormError(null);
    }
  }, [open, form]);

  const mutation = useMutation({
    mutationFn: (values: WorkspaceNameValues) =>
      workspacesApi.create({ name: values.name }).then((res) => res.data.workspace),
    onSuccess: (workspace) => {
      if (user?.id) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.root(user.id) });
      }
      pushToast({
        title: 'Workspace created',
        description: `${workspace.name} is ready to use.`,
        variant: 'success',
      });
      onOpenChange(false);
      onCreated?.(workspace);
    },
    onError: (err) => {
      setFormError(getDomainErrorMessage(err, 'Unable to create workspace.'));
    },
  });

  const handleSubmit = form.handleSubmit((values) => {
    setFormError(null);
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Create workspace</DialogTitle>
          <DialogDescription>
            Create an isolated workspace to organize projects, environments, and team access.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-status-critical/35 bg-status-critical/10 px-3 py-2 text-[13px] text-fg"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
                aria-hidden="true"
              />
              <span>{formError}</span>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="create-workspace-name">Workspace name</Label>
            <Input
              id="create-workspace-name"
              placeholder="e.g., Platform Engineering"
              autoFocus
              aria-invalid={Boolean(form.formState.errors.name)}
              {...form.register('name')}
            />
            {form.formState.errors.name ? (
              <p className="text-xs text-status-critical">{form.formState.errors.name.message}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? (
                <>
                  <Spinner className="h-3.5 w-3.5" />
                  Creating…
                </>
              ) : (
                'Create workspace'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
