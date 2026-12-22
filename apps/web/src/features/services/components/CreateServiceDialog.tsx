import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { monitoringApi } from '@/features/monitoring/api/monitoring.api';
import { servicesApi, type ServiceScope } from '@/features/services/api/services.api';
import { ServiceForm } from '@/features/services/components/ServiceForm';
import type { ServiceFormValues } from '@/features/services/schemas/service.schemas';
import type { MonitoredServiceDto } from '@/features/services/types/service.types';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { queryKeys } from '@/lib/query/query-client';
import { useUiStore } from '@/stores/ui-store';

export function CreateServiceDialog({
  open,
  onOpenChange,
  scope,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: ServiceScope;
  onCreated?: (service: MonitoredServiceDto) => void;
}) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const [serverError, setServerError] = useState<string | null>(null);

  const targetsQuery = useQuery({
    queryKey: queryKeys.workspaces.approvedTargets(
      userId,
      scope.workspaceId,
      scope.projectId,
      scope.environmentId,
    ),
    queryFn: ({ signal }) => monitoringApi.getApprovedTargets(scope, signal),
    enabled: Boolean(open && userId && scope.workspaceId && scope.projectId && scope.environmentId),
  });

  const createMutation = useMutation({
    mutationFn: (values: ServiceFormValues) =>
      servicesApi.create(scope, {
        ...values,
        description: values.description?.trim() ? values.description.trim() : null,
      }),
    onSuccess: (res) => {
      setServerError(null);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.workspaces.services(
          userId,
          scope.workspaceId,
          scope.projectId,
          scope.environmentId,
        ),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.workspaces.monitoring(
          userId,
          scope.workspaceId,
          scope.projectId,
          scope.environmentId,
        ),
      });
      pushToast({
        variant: 'success',
        title: 'Service registered',
        description: `${res.data.service.name} starts as Unknown until the first check completes.`,
      });
      onOpenChange(false);
      onCreated?.(res.data.service);
    },
    onError: (err) => {
      setServerError(getDomainErrorMessage(err));
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setServerError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-xl flex-col gap-0 overflow-hidden p-0 sm:max-h-[85vh]">
        <DialogHeader className="shrink-0 border-b border-border-subtle px-6 py-4 pr-12">
          <DialogTitle>Add monitored service</DialogTitle>
          <DialogDescription>
            Register an approved HTTP or HTTPS health endpoint for automatic monitoring.
          </DialogDescription>
        </DialogHeader>
        <ServiceForm
          approvedTargets={targetsQuery.data?.data.approvedTargets ?? []}
          isSubmitting={createMutation.isPending}
          submitLabel="Add service"
          serverError={serverError}
          onSubmit={(values) => createMutation.mutate(values)}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
