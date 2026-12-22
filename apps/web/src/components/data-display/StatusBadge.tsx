import { AlertTriangle, CheckCircle2, Clock, HelpCircle, ShieldCheck, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export type OperationalStatus =
  'healthy' | 'degraded' | 'unhealthy' | 'unknown' | 'pending' | 'critical' | 'resolved';

interface StatusMeta {
  label: string;
  variant: 'healthy' | 'warning' | 'critical' | 'neutral' | 'info' | 'mint';
  Icon: typeof CheckCircle2;
}

const STATUS_MAP: Record<OperationalStatus, StatusMeta> = {
  healthy: { label: 'Healthy', variant: 'healthy', Icon: CheckCircle2 },
  degraded: { label: 'Degraded', variant: 'warning', Icon: AlertTriangle },
  unhealthy: { label: 'Unhealthy', variant: 'critical', Icon: XCircle },
  unknown: { label: 'Unknown', variant: 'neutral', Icon: HelpCircle },
  pending: { label: 'Pending', variant: 'info', Icon: Clock },
  critical: { label: 'Critical', variant: 'critical', Icon: XCircle },
  resolved: { label: 'Resolved', variant: 'mint', Icon: ShieldCheck },
};

interface StatusBadgeProps {
  status: OperationalStatus;
  label?: string;
  className?: string;
}

/**
 * Status badge pairing semantic color with both an icon and a text label
 * so status is never communicated by color alone.
 */
export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const meta = STATUS_MAP[status];
  const Icon = meta.Icon;

  return (
    <Badge variant={meta.variant} className={cn('gap-1.5', className)}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label ?? meta.label}</span>
    </Badge>
  );
}
