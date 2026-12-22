import { cn } from '@/lib/utils';
import type { RealtimeConnectionState } from '@/lib/realtime/socket.types';

const CONNECTION_META: Record<
  RealtimeConnectionState,
  { label: string; dotClass: string; textClass: string; borderClass: string }
> = {
  live: {
    label: 'Live',
    dotClass: 'bg-status-healthy',
    textClass: 'text-status-healthy',
    borderClass: 'border-status-healthy/30 bg-status-healthy/10',
  },
  connecting: {
    label: 'Connecting',
    dotClass: 'bg-status-info animate-pulse',
    textClass: 'text-status-info',
    borderClass: 'border-status-info/30 bg-status-info/10',
  },
  reconnecting: {
    label: 'Reconnecting',
    dotClass: 'bg-status-warning animate-pulse',
    textClass: 'text-status-warning',
    borderClass: 'border-status-warning/30 bg-status-warning/10',
  },
  offline: {
    label: 'Offline',
    dotClass: 'bg-fg-muted',
    textClass: 'text-fg-secondary',
    borderClass: 'border-border-subtle bg-elevated',
  },
};

export function LiveConnectionStatus({ state }: { state: RealtimeConnectionState }) {
  const meta = CONNECTION_META[state];
  return (
    <span
      role="status"
      aria-live="polite"
      data-testid="live-connection-status"
      data-connection-state={state}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium',
        meta.borderClass,
        meta.textClass,
      )}
    >
      <span className={cn('h-2 w-2 rounded-full', meta.dotClass)} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}
