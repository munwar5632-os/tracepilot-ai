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
  projectFormSchema,
  type ProjectFormValues,
} from '@/features/projects/schemas/project.schemas';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { queryKeys } from '@/lib/query/query-client';
import { useUiStore } from '@/stores/ui-store';
import type { ProjectDto } from '@/types/domain';

interface CreateProjectDialogProps {
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (project: ProjectDto) => void;
}

export function CreateProjectDialog({
  workspaceId,
  open,
  onOpenChange,
  onCreated,
}: CreateProjectDialogProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<ProjectFormValues>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: { name: '', slug: '', description: '' },
  });

  useEffect(() => {
    if (open) {
      form.reset({ name: '', slug: '', description: '' });
      setFormError(null);
    }
  }, [open, form]);

  const mutation = useMutation({
    mutationFn: (values: ProjectFormValues) =>
      projectsApi
        .create(workspaceId, {
          name: values.name,
          ...(values.slug ? { slug: values.slug } : {}),
          description: values.description ? values.description : null,
        })
        .then((res) => res.data.project),
    onSuccess: (project) => {
      if (user?.id) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.projects(user.id, workspaceId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.detail(user.id, workspaceId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.list(user.id, { limit: 100 }),
        });
      }
      pushToast({
        title: 'Project created',
        description: `${project.name} was created with a default Development environment.`,
        variant: 'success',
      });
      onOpenChange(false);
      onCreated?.(project);
    },
    onError: (err) => {
      setFormError(getDomainErrorMessage(err, 'Unable to create project.'));
    },
  });

  const handleSubmit = form.handleSubmit((values) => {
    setFormError(null);
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Create project</DialogTitle>
          <DialogDescription>
            A default Development environment is created automatically with every new project.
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
            <Label htmlFor="create-project-name">Project name</Label>
            <Input
              id="create-project-name"
              placeholder="e.g., AI Support Desk"
              autoFocus
              aria-invalid={Boolean(form.formState.errors.name)}
              {...form.register('name')}
            />
            {form.formState.errors.name ? (
              <p className="text-xs text-status-critical">{form.formState.errors.name.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-project-slug">
              Slug <span className="font-normal text-fg-muted">(optional)</span>
            </Label>
            <Input
              id="create-project-slug"
              placeholder="ai-support-desk"
              aria-invalid={Boolean(form.formState.errors.slug)}
              {...form.register('slug')}
            />
            {form.formState.errors.slug ? (
              <p className="text-xs text-status-critical">{form.formState.errors.slug.message}</p>
            ) : (
              <p className="text-xs text-fg-muted">
                Leave blank to generate automatically from the project name.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-project-description">
              Description <span className="font-normal text-fg-muted">(optional)</span>
            </Label>
            <Textarea
              id="create-project-description"
              placeholder="Briefly describe what this application does."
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
                  Creating…
                </>
              ) : (
                'Create project'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
