import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { monitoringSocket } from '@/lib/realtime/socket-client';
import type { MonitoringSubscriptionScope } from '@/lib/realtime/socket.types';

/**
 * Subscribes the active tab to an authorized environment or service monitoring scope.
 * Handles React StrictMode double-mounts, reconnect reconciliation, and stale-event filtering.
 */
export function useMonitoringSubscription(scope: MonitoringSubscriptionScope | null) {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const userId = user?.id ?? null;
  const prevStateRef = useRef(monitoringSocket.getState());
  const invalidateTimerRef = useRef<number | null>(null);

  const wsId = scope?.workspaceId ?? '';
  const projId = scope?.projectId ?? '';
  const envId = scope?.environmentId ?? '';
  const svcId = scope?.serviceId ?? '';

  useEffect(() => {
    if (!wsId || !projId || !envId || !userId) return;

    const currentScope: MonitoringSubscriptionScope = svcId
      ? { workspaceId: wsId, projectId: projId, environmentId: envId, serviceId: svcId }
      : { workspaceId: wsId, projectId: projId, environmentId: envId };

    const unsubscribe = monitoringSocket.subscribe(currentScope);

    const scheduleInvalidate = () => {
      if (invalidateTimerRef.current !== null) return;
      invalidateTimerRef.current = window.setTimeout(() => {
        invalidateTimerRef.current = null;
        void queryClient.invalidateQueries({
          queryKey: ['u', userId, 'workspaces', wsId, 'projects', projId, 'environments', envId],
        });
      }, 250);
    };

    const offEvent = monitoringSocket.onEvent((event) => {
      if (
        event.workspaceId !== wsId ||
        event.projectId !== projId ||
        event.environmentId !== envId
      ) {
        return;
      }
      if (svcId && event.serviceId !== svcId) return;
      scheduleInvalidate();
    });

    const offState = monitoringSocket.onStateChange((next) => {
      const prev = prevStateRef.current;
      prevStateRef.current = next;
      if (prev === 'reconnecting' && next === 'live') {
        scheduleInvalidate();
      }
    });

    return () => {
      unsubscribe();
      offEvent();
      offState();
      if (invalidateTimerRef.current !== null) {
        window.clearTimeout(invalidateTimerRef.current);
        invalidateTimerRef.current = null;
      }
    };
  }, [wsId, projId, envId, svcId, userId, queryClient]);
}
