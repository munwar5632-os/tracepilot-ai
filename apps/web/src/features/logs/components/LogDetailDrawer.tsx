import { Check, Copy, Link2, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LogLevelBadge } from '@/features/logs/components/LogLevelBadge';
import { formatLogDateTime } from '@/features/logs/utils/log-format';
import type { LogEntryDto } from '@/features/logs/types/log.types';

function CopyMiniButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-7 gap-1.5 text-xs"
      onClick={() => {
        void navigator.clipboard?.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-brand-mint" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      {copied ? 'Copied' : label}
    </Button>
  );
}

export function LogDetailDrawer({
  log,
  open,
  onOpenChange,
  onFilterByRequestId,
  onFilterByTraceId,
}: {
  log: LogEntryDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onFilterByRequestId: (requestId: string) => void;
  onFilterByTraceId: (traceId: string) => void;
}) {
  if (!log) return null;

  const jsonPayload = JSON.stringify(log, null, 2);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        className="flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0 sm:h-auto sm:max-h-[88vh] sm:w-[calc(100%-2rem)]"
      >
        <DialogHeader className="shrink-0 flex-row items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <LogLevelBadge level={log.level} />
              <span className="truncate text-xs font-medium text-fg-secondary">
                {log.serviceName}
              </span>
              {log.source ? (
                <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[11px] text-fg-muted">
                  {log.source}
                </span>
              ) : null}
            </div>
            <DialogTitle className="break-words font-mono text-sm leading-snug text-fg">
              {log.message}
            </DialogTitle>
            <DialogDescription className="text-xs text-fg-muted">
              Event {formatLogDateTime(log.timestamp)} · Ingested{' '}
              {formatLogDateTime(log.ingestedAt)}
            </DialogDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            aria-label="Close log details"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <CopyMiniButton value={jsonPayload} label="Copy JSON" />
            <CopyMiniButton value={log.message} label="Copy message" />
            {log.requestId ? (
              <>
                <CopyMiniButton value={log.requestId} label="Copy request ID" />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => {
                    onFilterByRequestId(log.requestId!);
                    onOpenChange(false);
                  }}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Related by request
                </Button>
              </>
            ) : null}
            {log.traceId ? (
              <>
                <CopyMiniButton value={log.traceId} label="Copy trace ID" />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => {
                    onFilterByTraceId(log.traceId!);
                    onOpenChange(false);
                  }}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Related by trace
                </Button>
              </>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-lg border border-border-subtle bg-elevated/30 p-3.5 text-xs sm:grid-cols-2">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-fg-muted">Request ID</div>
              <div className="mt-0.5 break-all font-mono text-fg">{log.requestId ?? '—'}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-fg-muted">Trace ID</div>
              <div className="mt-0.5 break-all font-mono text-fg">{log.traceId ?? '—'}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-fg-muted">HTTP</div>
              <div className="mt-0.5 break-all font-mono text-fg">
                {log.httpMethod || log.httpRoute || log.httpStatusCode
                  ? `${log.httpMethod ?? ''} ${log.httpRoute ?? ''} ${log.httpStatusCode ?? ''}`.trim()
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-fg-muted">Duration</div>
              <div className="mt-0.5 font-mono text-fg">
                {typeof log.durationMs === 'number' ? `${log.durationMs} ms` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-fg-muted">Error type</div>
              <div className="mt-0.5 break-all font-mono text-status-critical">
                {log.errorType ?? '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-fg-muted">Event ID</div>
              <div className="mt-0.5 break-all font-mono text-fg-secondary">
                {log.eventId ?? '—'}
              </div>
            </div>
          </div>

          {log.stackTrace ? (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-fg-secondary">Sanitized stack trace</div>
              <pre className="max-h-56 overflow-auto rounded-lg border border-status-critical/25 bg-canvas p-3 font-mono text-[11px] leading-relaxed text-fg whitespace-pre-wrap break-all">
                {log.stackTrace}
              </pre>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-fg-secondary">Structured metadata</div>
            {log.metadata && Object.keys(log.metadata).length > 0 ? (
              <pre className="max-h-64 overflow-auto rounded-lg border border-border-subtle bg-canvas p-3 font-mono text-[11px] leading-relaxed text-fg whitespace-pre-wrap break-all">
                {JSON.stringify(log.metadata, null, 2)}
              </pre>
            ) : (
              <div className="rounded-lg border border-dashed border-border-subtle px-3 py-2 text-xs text-fg-muted">
                No structured metadata attached to this event.
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
