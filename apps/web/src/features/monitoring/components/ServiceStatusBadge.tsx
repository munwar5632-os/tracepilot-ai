import { AlertTriangle, CheckCircle2, HelpCircle, PauseCircle, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ServiceStatus } from '@/lib/realtime/socket.types';

const STATUS_META: Record<
  ServiceStatus,
  { label: string; className: string; Icon: typeof CheckCircle2 }
> = {
  HEALTHY: {
    label: 'Healthy',
    className: 'border-status-healthy/35 bg-status-healthy/12 text-status-healthy',
    Icon: CheckCircle2,
  },
  DEGRADED: {
    label: 'Degraded',
    className: 'border-status-warning/35 bg-status-warning/12 text-status-warning',
    Icon: AlertTriangle,
  },
  DOWN: {
    label: 'Down',
    className: 'border-status-critical/35 bg-status-critical/12 text-status-critical',
    Icon: XCircle,
  },
  PAUSED: {
    label: 'Paused',
    className: 'border-border-strong bg-elevated text-fg-secondary',
    Icon: PauseCircle,
  },
  UNKNOWN: {
    label: 'Unknown',
    className: 'border-border-subtle bg-elevated text-fg-muted',
    Icon: HelpCircle,
  },
};

export function ServiceStatusBadge({
  status,
  className,
}: {
  status: ServiceStatus;
  className?: string;
}) {
  const meta = STATUS_META[status] ?? STATUS_META.UNKNOWN;
  const Icon = meta.Icon;

  return (
    <span
      data-status={status}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        meta.className,
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}
