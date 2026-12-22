import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/features/auth/api/auth.api';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { broadcastAuthEvent } from '@/lib/api/refresh-manager';
import { queryKeys } from '@/lib/query/query-client';

export function useSessions() {
  const status = useAuthStore((s) => s.status);
  const enabled = status === 'authenticated' || status === 'verification-required';

  return useQuery({
    queryKey: queryKeys.auth.sessions,
    queryFn: () => authApi.listSessions().then((res) => res.data.sessions),
    enabled,
  });
}

export function useRevokeSession() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: { sessionId: string; isCurrent: boolean }) => {
      await authApi.revokeSession(params.sessionId);
      return params;
    },
    onSuccess: (params) => {
      if (params.isCurrent) {
        useAuthStore.getState().clearSession('unauthenticated');
        queryClient.clear();
        broadcastAuthEvent('logout');
        return;
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.auth.sessions });
    },
  });
}
