import { useMutation, useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/features/auth/api/auth.api';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { broadcastAuthEvent } from '@/lib/api/refresh-manager';

export function useLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: { email: string; password: string }) => authApi.login(payload),
    onSuccess: (response) => {
      // Clear any stale cached data from a previous account before storing the new session.
      queryClient.clear();
      useAuthStore.getState().setSession({
        accessToken: response.data.accessToken,
        user: response.data.user,
      });
      broadcastAuthEvent('account-changed');
    },
  });
}
