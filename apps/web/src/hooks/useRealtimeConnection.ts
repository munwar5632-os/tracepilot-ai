import { useEffect, useState } from 'react';
import { monitoringSocket } from '@/lib/realtime/socket-client';
import type { RealtimeConnectionState } from '@/lib/realtime/socket.types';

export function useRealtimeConnection(): RealtimeConnectionState {
  const [state, setState] = useState<RealtimeConnectionState>(() => monitoringSocket.getState());

  useEffect(() => {
    return monitoringSocket.onStateChange(setState);
  }, []);

  return state;
}
