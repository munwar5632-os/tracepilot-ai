import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { resolveSocketUrl } from '@/lib/realtime/socket-client';
import type { IncidentScope } from '@/features/incidents/api/incidents.api';

export const investigationKey = (userId: string, scope: IncidentScope) =>
  ['u', userId, 'investigations', scope] as const;
export const active = (status?: string) => status === 'QUEUED' || status === 'RUNNING';

export function useInvestigationUpdates(userId: string, scope: IncidentScope, enabled: boolean) {
  const client = useQueryClient();
  const token = useAuthStore((s) => s.accessToken);
  const { workspaceId, projectId, environmentId } = scope;
  useEffect(() => {
    if (!token || !enabled) return;
    const selected = { workspaceId, projectId, environmentId };
    const key = investigationKey(userId, selected);
    const socket = io(resolveSocketUrl(), {
      auth: { token },
      transports: ['websocket', 'polling'],
      withCredentials: true,
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const invalidate = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        void client.invalidateQueries({ queryKey: key });
      }, 350);
    };
    const connect = () => {
      socket.emit('incidents:subscribe', selected, (response: { ok: boolean }) => {
        if (response.ok) invalidate();
        else void client.invalidateQueries({ queryKey: key });
      });
    };
    const revoked = () => {
      void client.invalidateQueries({ queryKey: key });
      socket.disconnect();
    };
    socket.on('connect', connect);
    socket.on('investigations:event', invalidate);
    socket.on('monitoring:revoked', revoked);
    return () => {
      if (timer) clearTimeout(timer);
      socket.emit('incidents:unsubscribe', selected);
      socket.disconnect();
    };
  }, [token, enabled, userId, workspaceId, projectId, environmentId, client]);
}
