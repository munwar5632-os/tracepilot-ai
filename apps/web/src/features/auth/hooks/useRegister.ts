import { useMutation } from '@tanstack/react-query';
import { authApi } from '@/features/auth/api/auth.api';
import { useAuthStore } from '@/features/auth/store/auth.store';

export function useRegister() {
  return useMutation({
    // Explicitly send only backend-supported fields (never confirmPassword).
    mutationFn: (payload: { fullName: string; email: string; password: string }) =>
      authApi.register(payload),
    onSuccess: (_response, variables) => {
      useAuthStore.getState().setPendingEmail(variables.email.trim().toLowerCase());
    },
  });
}
