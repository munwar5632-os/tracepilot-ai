import { useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { monitoringSocket } from '@/lib/realtime/socket-client';

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (status === 'authenticated' && accessToken && user?.emailVerified) {
      monitoringSocket.connect(accessToken);
    } else {
      monitoringSocket.disconnect();
    }
  }, [accessToken, status, user?.emailVerified]);

  useEffect(() => {
    const offRevoked = monitoringSocket.onRevoked((info) => {
      if (info.reason === 'SESSION_REVOKED' || info.reason === 'TOKEN_INVALID') {
        monitoringSocket.disconnect();
      }
      if (info.workspaceId && user?.id) {
        void queryClient.invalidateQueries({
          queryKey: ['u', user.id, 'workspaces', info.workspaceId],
        });
      }
    });
    return () => {
      offRevoked();
    };
  }, [queryClient, user?.id]);

  return <>{children}</>;
}
