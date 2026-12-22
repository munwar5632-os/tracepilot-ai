import { CopyButton } from '@/components/data-display/CopyButton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  formatAuditAction,
  formatResourceType,
  sanitizeAuditMetadata,
} from '@/features/audit/utils/audit-format';
import { formatDateTime } from '@/lib/utils/format';
import type { AuditLogDto } from '@/types/domain';

interface AuditEventDrawerProps {
  event: AuditLogDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AuditEventDrawer({ event, open, onOpenChange }: AuditEventDrawerProps) {
  const safeMetadata = sanitizeAuditMetadata(event?.metadata);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{event ? formatAuditAction(event.action) : 'Audit event'}</DialogTitle>
          <DialogDescription>
            {event ? formatDateTime(event.createdAt) : 'Event details'}
          </DialogDescription>
        </DialogHeader>

        {event ? (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-1 gap-3 rounded-lg border border-border-subtle bg-canvas/60 p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-medium text-fg-secondary">Actor</dt>
                <dd className="mt-1 text-fg">
                  {event.actor ? (
                    <>
                      <div className="font-medium">{event.actor.fullName}</div>
                      <div className="truncate text-fg-muted">{event.actor.email}</div>
                    </>
                  ) : (
                    'System'
                  )}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-fg-secondary">Resource</dt>
                <dd className="mt-1 text-fg">
                  <div className="font-medium">{formatResourceType(event.resourceType)}</div>
                  {event.resourceId ? (
                    <div className="truncate font-mono text-fg-muted">{event.resourceId}</div>
                  ) : null}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="font-medium text-fg-secondary">Correlation ID</dt>
                <dd className="mt-1 flex items-center gap-2">
                  <code className="truncate rounded border border-border-subtle bg-surface px-2 py-1 font-mono text-xs text-fg">
                    {event.correlationId ?? '—'}
                  </code>
                  {event.correlationId ? (
                    <CopyButton value={event.correlationId} label="Copy ID" />
                  ) : null}
                </dd>
              </div>
            </dl>

            {safeMetadata ? (
              <div className="space-y-1.5">
                <h4 className="text-xs font-medium text-fg-secondary">Details</h4>
                <pre className="max-h-56 overflow-auto rounded-lg border border-border-subtle bg-canvas p-3 font-mono text-xs text-fg">
                  {JSON.stringify(safeMetadata, null, 2)}
                </pre>
              </div>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
