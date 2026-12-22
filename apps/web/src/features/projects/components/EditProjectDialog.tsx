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
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { projectsApi } from '@/features/projects/api/projects.api';
import {
  updateProjectFormSchema,
  type UpdateProjectFormValues,
} from '@/features/projects/schemas/project.schemas';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { queryKeys } from '@/lib/query/query-client';
import { useUiStore } from '@/stores/ui-store';
import type { ProjectDto } from '@/types/domain';

interface EditProjectDialogProps {
  workspaceId: string;
  project: ProjectDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated?: (project: ProjectDto) => void;
}

export function EditProjectDialog({
  workspaceId,
  project,
  open,
  onOpenChange,
  onUpdated,
}: EditProjectDialogProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<UpdateProjectFormValues>({
    resolver: zodResolver(updateProjectFormSchema),
    defaultValues: { name: '', description: '' },
  });

  useEffect(() => {
    if (open && project) {
      form.reset({
        name: project.name,
        description: project.description ?? '',
      });
      setFormError(null);
    }
  }, [open, project, form]);

  const mutation = useMutation({
    mutationFn: (values: UpdateProjectFormValues) =>
      projectsApi
        .update(workspaceId, project!.id, {
          name: values.name,
          description: values.description ? values.description : null,
        })
        .then((res) => res.data.project),
    onSuccess: (updated) => {
      if (user?.id) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.projects(user.id, workspaceId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.project(user.id, workspaceId, updated.id),
        });
      }
      pushToast({
        title: 'Project updated',
        description: `${updated.name} changes have been saved.`,
        variant: 'success',
      });
      onOpenChange(false);
      onUpdated?.(updated);
    },
    onError: (err) => {
      setFormError(getDomainErrorMessage(err, 'Unable to update project.'));
    },
  });

  const handleSubmit = form.handleSubmit((values) => {
    if (!project) return;
    setFormError(null);
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit project</DialogTitle>
          <DialogDescription>Update the display name or description.</DialogDescription>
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
            <Label htmlFor="edit-project-name">Project name</Label>
            <Input
              id="edit-project-name"
              aria-invalid={Boolean(form.formState.errors.name)}
              {...form.register('name')}
            />
            {form.formState.errors.name ? (
              <p className="text-xs text-status-critical">{form.formState.errors.name.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-project-description">
              Description <span className="font-normal text-fg-muted">(optional)</span>
            </Label>
            <Textarea
              id="edit-project-description"
              rows={3}
              aria-invalid={Boolean(form.formState.errors.description)}
              {...form.register('description')}
            />
            {form.formState.errors.description ? (
              <p className="text-xs text-status-critical">
                {form.formState.errors.description.message}
              </p>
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
                  Saving…
                </>
              ) : (
                'Save changes'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
