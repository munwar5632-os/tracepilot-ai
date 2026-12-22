import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { environmentsApi } from '@/features/environments/api/environments.api';
import {
  createEnvironmentSchema,
  type CreateEnvironmentValues,
} from '@/features/environments/schemas/environment.schemas';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { queryKeys } from '@/lib/query/query-client';
import { ENVIRONMENT_TYPE_LABELS } from '@/lib/utils/format';
import { useUiStore } from '@/stores/ui-store';
import type { EnvironmentDto, EnvironmentType } from '@/types/domain';

const ENV_TYPES: readonly EnvironmentType[] = ['DEVELOPMENT', 'STAGING', 'PRODUCTION', 'CUSTOM'];

interface EnvironmentFormDialogProps {
  workspaceId: string;
  projectId: string;
  environment?: EnvironmentDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EnvironmentFormDialog({
  workspaceId,
  projectId,
  environment = null,
  open,
  onOpenChange,
}: EnvironmentFormDialogProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const [formError, setFormError] = useState<string | null>(null);
  const isEditing = Boolean(environment);

  const form = useForm<CreateEnvironmentValues>({
    resolver: zodResolver(createEnvironmentSchema),
    defaultValues: { name: '', slug: '', type: 'STAGING' },
  });

  useEffect(() => {
    if (open) {
      form.reset({
        name: environment?.name ?? '',
        slug: environment?.slug ?? '',
        type: environment?.type ?? 'STAGING',
      });
      setFormError(null);
    }
  }, [open, environment, form]);

  const mutation = useMutation({
    mutationFn: async (values: CreateEnvironmentValues) => {
      if (environment) {
        return environmentsApi
          .update(workspaceId, projectId, environment.id, {
            name: values.name,
            type: values.type,
          })
          .then((res) => res.data.environment);
      }
      return environmentsApi
        .create(workspaceId, projectId, {
          name: values.name,
          ...(values.slug ? { slug: values.slug } : {}),
          type: values.type,
        })
        .then((res) => res.data.environment);
    },
    onSuccess: (saved) => {
      if (user?.id) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.environments(user.id, workspaceId, projectId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.project(user.id, workspaceId, projectId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.projects(user.id, workspaceId),
        });
      }
      pushToast({
        title: isEditing ? 'Environment updated' : 'Environment created',
        description: `${saved.name} (${ENVIRONMENT_TYPE_LABELS[saved.type]}) is ready.`,
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      setFormError(
        getDomainErrorMessage(
          err,
          isEditing ? 'Unable to update environment.' : 'Unable to create environment.',
        ),
      );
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
          <DialogTitle>{isEditing ? 'Edit environment' : 'Create environment'}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Update the environment display name or classification.'
              : 'Add a deployment environment for this project.'}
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
            <Label htmlFor="env-form-name">Environment name</Label>
            <Input
              id="env-form-name"
              placeholder="e.g., Staging"
              autoFocus
              aria-invalid={Boolean(form.formState.errors.name)}
              {...form.register('name')}
            />
            {form.formState.errors.name ? (
              <p className="text-xs text-status-critical">{form.formState.errors.name.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="env-form-type">Type</Label>
            <Controller
              control={form.control}
              name="type"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="env-form-type">
                    <SelectValue placeholder="Select environment type" />
                  </SelectTrigger>
                  <SelectContent>
                    {ENV_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {ENVIRONMENT_TYPE_LABELS[type]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          {!isEditing ? (
            <div className="space-y-1.5">
              <Label htmlFor="env-form-slug">
                Slug <span className="font-normal text-fg-muted">(optional)</span>
              </Label>
              <Input
                id="env-form-slug"
                placeholder="staging"
                aria-invalid={Boolean(form.formState.errors.slug)}
                {...form.register('slug')}
              />
              {form.formState.errors.slug ? (
                <p className="text-xs text-status-critical">{form.formState.errors.slug.message}</p>
              ) : (
                <p className="text-xs text-fg-muted">
                  Leave blank to generate automatically from the name.
                </p>
              )}
            </div>
          ) : null}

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
                  {isEditing ? 'Saving…' : 'Creating…'}
                </>
              ) : isEditing ? (
                'Save changes'
              ) : (
                'Create environment'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
