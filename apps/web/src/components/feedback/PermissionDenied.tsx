import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PermissionDeniedProps {
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function PermissionDenied({
  title = 'Permission required',
  description = 'Your current workspace role does not allow this action. Contact a workspace ADMIN if you need access.',
  action,
  className,
}: PermissionDeniedProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-status-warning/35 bg-status-warning/10 px-6 py-10 text-center',
        className,
      )}
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-status-warning/35 bg-surface text-status-warning">
        <ShieldAlert className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-3 text-sm font-semibold text-fg">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-fg-secondary">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
