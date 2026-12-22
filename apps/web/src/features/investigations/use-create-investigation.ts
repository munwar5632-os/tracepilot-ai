import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useUiStore } from '@/stores/ui-store';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import type { IncidentScope } from '@/features/incidents/api/incidents.api';
import { investigationsApi, investigationPath } from './investigations-api';
import { investigationKey } from './use-investigations';

export function useCreateInvestigation(scope: IncidentScope, userId: string, incidentId: string) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const pushToast = useUiStore((s) => s.pushToast);
  return useMutation({
    mutationFn: () => investigationsApi.create(scope, incidentId),
    onSuccess: (res) => {
      void client.invalidateQueries({ queryKey: investigationKey(userId, scope) });
      pushToast({
        variant: 'success',
        title: res.data.deduplicated ? 'Existing investigation opened' : 'AI investigation queued',
      });
      navigate(investigationPath(scope, incidentId, res.data.investigation.id));
    },
    onError: (err) =>
      pushToast({
        variant: 'error',
        title: 'Unable to start AI investigation',
        description: getDomainErrorMessage(err),
      }),
  });
}
