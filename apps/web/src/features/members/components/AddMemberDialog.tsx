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
import { membersApi } from '@/features/members/api/members.api';
import { addMemberSchema, type AddMemberValues } from '@/features/members/schemas/member.schemas';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { useUiStore } from '@/stores/ui-store';
import type { WorkspaceRole } from '@/types/domain';

const ROLES: readonly WorkspaceRole[] = ['ADMIN', 'DEVELOPER', 'VIEWER'];

interface AddMemberDialogProps {
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddMemberDialog({ workspaceId, open, onOpenChange }: AddMemberDialogProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<AddMemberValues>({
    resolver: zodResolver(addMemberSchema),
    defaultValues: { email: '', role: 'DEVELOPER' },
  });

  const selectedRole = form.watch('role');

  useEffect(() => {
    if (open) {
      form.reset({ email: '', role: 'DEVELOPER' });
      setFormError(null);
    }
  }, [open, form]);

  const mutation = useMutation({
    mutationFn: (values: AddMemberValues) =>
      membersApi.add(workspaceId, values).then((res) => res.data.member),
    onSuccess: (member) => {
      if (user?.id) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.members(user.id, workspaceId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces.detail(user.id, workspaceId),
        });
      }
      pushToast({
        title: 'Member added',
        description: `${member.fullName} joined as ${ROLE_LABELS[member.role]}.`,
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      setFormError(
        getDomainErrorMessage(
          err,
          'Unable to add member. Confirm the account exists and has a verified email.',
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
          <DialogTitle>Add member</DialogTitle>
          <DialogDescription>
            Add an existing TracePilot account with a verified email address to this workspace.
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
            <Label htmlFor="add-member-email">Email address</Label>
            <Input
              id="add-member-email"
              type="email"
              placeholder="teammate@company.com"
              autoFocus
              aria-invalid={Boolean(form.formState.errors.email)}
              {...form.register('email')}
            />
            {form.formState.errors.email ? (
              <p className="text-xs text-status-critical">{form.formState.errors.email.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="add-member-role">Role</Label>
            <Controller
              control={form.control}
              name="role"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="add-member-role">
                    <SelectValue placeholder="Select a role" />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLES.map((role) => (
                      <SelectItem key={role} value={role}>
                        {ROLE_LABELS[role]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <p className="text-xs leading-relaxed text-fg-muted">
              {ROLE_DESCRIPTIONS[selectedRole]}
            </p>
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
                  Adding…
                </>
              ) : (
                'Add member'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
