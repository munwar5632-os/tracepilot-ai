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

export function EditServiceDialog({
  open,
  onOpenChange,
  scope,
  service,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: ServiceScope;
  service: MonitoredServiceDto;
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
    enabled: Boolean(open && userId),
  });

  const updateMutation = useMutation({
    mutationFn: (values: ServiceFormValues) =>
      servicesApi.update(scope, service.id, {
        ...values,
        description: values.description?.trim() ? values.description.trim() : null,
      }),
    onSuccess: () => {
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
      pushToast({ variant: 'success', title: 'Service updated' });
      onOpenChange(false);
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
          <DialogTitle>Edit service</DialogTitle>
          <DialogDescription>
            Changing the endpoint, method, expected status, or interval bumps the configuration
            version.
          </DialogDescription>
        </DialogHeader>
        <ServiceForm
          key={`${service.id}-${service.configurationVersion}`}
          defaultValues={{
            name: service.name,
            description: service.description ?? '',
            serviceType: service.serviceType,
            targetUrl: service.targetUrl,
            httpMethod: service.httpMethod,
            expectedStatusCode: service.expectedStatusCode,
            checkIntervalSeconds: service.checkIntervalSeconds,
            timeoutMs: service.timeoutMs,
            failureThreshold: service.failureThreshold,
            recoveryThreshold: service.recoveryThreshold,
          }}
          approvedTargets={targetsQuery.data?.data.approvedTargets ?? []}
          isSubmitting={updateMutation.isPending}
          submitLabel="Save changes"
          serverError={serverError}
          onSubmit={(values) => updateMutation.mutate(values)}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
