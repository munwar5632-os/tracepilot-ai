import { CheckCircle2, Copy, Eye, XCircle } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/feedback/EmptyState';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatDateTime } from '@/lib/utils/format';
import { useUiStore } from '@/stores/ui-store';
import type { HealthCheckDto } from '@/features/services/types/service.types';
import type { CheckFailureCategory, CheckOutcome } from '@/lib/realtime/socket.types';

export function CheckHistoryTable({
  checks,
  isLoading,
  outcomeFilter,
  categoryFilter,
  onOutcomeChange,
  onCategoryChange,
  hasMore,
  canGoPrev,
  onNextPage,
  onPrevPage,
}: {
  checks: HealthCheckDto[];
  isLoading: boolean;
  outcomeFilter: CheckOutcome | 'ALL';
  categoryFilter: CheckFailureCategory | 'ALL';
  onOutcomeChange: (v: CheckOutcome | 'ALL') => void;
  onCategoryChange: (v: CheckFailureCategory | 'ALL') => void;
  hasMore: boolean;
  canGoPrev: boolean;
  onNextPage: () => void;
  onPrevPage: () => void;
}) {
  const [selected, setSelected] = useState<HealthCheckDto | null>(null);
  const pushToast = useUiStore((s) => s.pushToast);

  const copyExecutionId = async (execId: string) => {
    try {
      await navigator.clipboard.writeText(execId);
      pushToast({ variant: 'success', title: 'Execution ID copied' });
    } catch {
      pushToast({ variant: 'error', title: 'Could not copy execution ID' });
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={outcomeFilter}
          onValueChange={(v) => onOutcomeChange(v as CheckOutcome | 'ALL')}
        >
          <SelectTrigger className="h-8 w-[140px] text-xs" aria-label="Filter by outcome">
            <SelectValue placeholder="Outcome" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All outcomes</SelectItem>
            <SelectItem value="SUCCESS">Success</SelectItem>
            <SelectItem value="FAILURE">Failure</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={categoryFilter}
          onValueChange={(v) => onCategoryChange(v as CheckFailureCategory | 'ALL')}
        >
          <SelectTrigger className="h-8 w-[180px] text-xs" aria-label="Filter by failure category">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All categories</SelectItem>
            <SelectItem value="UNEXPECTED_STATUS">Unexpected status</SelectItem>
            <SelectItem value="TIMEOUT">Timeout</SelectItem>
            <SelectItem value="CONNECTION_ERROR">Connection error</SelectItem>
            <SelectItem value="DNS_ERROR">DNS error</SelectItem>
            <SelectItem value="TLS_ERROR">TLS error</SelectItem>
            <SelectItem value="TARGET_DISALLOWED">Target disallowed</SelectItem>
            <SelectItem value="INTERNAL_ERROR">Internal error</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="rounded-lg border border-border-subtle bg-surface p-6 text-center text-xs text-fg-muted">
          Loading check history…
        </div>
      ) : checks.length === 0 ? (
        <EmptyState
          title="No health checks recorded"
          description="Checks will appear here after scheduled probes run or you trigger a manual check."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border-subtle bg-surface">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border-subtle bg-elevated/60 text-fg-secondary">
              <tr>
                <th className="px-3 py-2.5 font-medium">Timestamp</th>
                <th className="px-3 py-2.5 font-medium">Trigger</th>
                <th className="px-3 py-2.5 font-medium">Outcome</th>
                <th className="px-3 py-2.5 font-medium">HTTP</th>
                <th className="px-3 py-2.5 font-medium">Latency</th>
                <th className="px-3 py-2.5 font-medium">Category</th>
                <th className="px-3 py-2.5 text-right font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {checks.map((check) => (
                <tr key={check.id} className="hover:bg-elevated/40">
                  <td className="whitespace-nowrap px-3 py-2.5 text-fg">
                    {formatDateTime(check.startedAt)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="rounded border border-border-subtle bg-elevated px-1.5 py-0.5 text-[11px] font-medium text-fg-secondary">
                      {check.triggerType}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        check.outcome === 'SUCCESS' ? 'text-status-healthy' : 'text-status-critical'
                      }`}
                    >
                      {check.outcome === 'SUCCESS' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {check.outcome}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-fg-secondary">
                    {check.httpStatusCode ?? '—'}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-fg">{check.latencyMs} ms</td>
                  <td className="px-3 py-2.5 text-fg-secondary">{check.failureCategory ?? '—'}</td>
                  <td className="px-3 py-2.5 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2"
                      onClick={() => setSelected(check)}
                      aria-label={`View details for check ${check.executionId}`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canGoPrev || hasMore ? (
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" size="sm" disabled={!canGoPrev} onClick={onPrevPage}>
            Previous
          </Button>
          <Button variant="outline" size="sm" disabled={!hasMore} onClick={onNextPage}>
            Next
          </Button>
        </div>
      ) : null}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Health check details</DialogTitle>
            <DialogDescription>
              {selected ? `Recorded ${formatDateTime(selected.startedAt)}` : ''}
            </DialogDescription>
          </DialogHeader>
          {selected ? (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-md border border-border-subtle bg-elevated/40 p-3 text-xs">
                <div>
                  <div className="text-fg-muted">Outcome</div>
                  <div className="font-medium text-fg">{selected.outcome}</div>
                </div>
                <div>
                  <div className="text-fg-muted">Trigger</div>
                  <div className="font-medium text-fg">{selected.triggerType}</div>
                </div>
                <div>
                  <div className="text-fg-muted">HTTP status</div>
                  <div className="font-mono text-fg">{selected.httpStatusCode ?? '—'}</div>
                </div>
                <div>
                  <div className="text-fg-muted">Latency</div>
                  <div className="font-mono text-fg">{selected.latencyMs} ms</div>
                </div>
                <div>
                  <div className="text-fg-muted">Failure category</div>
                  <div className="text-fg">{selected.failureCategory ?? 'None'}</div>
                </div>
                <div>
                  <div className="text-fg-muted">Config version</div>
                  <div className="font-mono text-fg">v{selected.configurationVersion}</div>
                </div>
              </div>
              {selected.safeErrorMessage ? (
                <div className="rounded-md border border-status-critical/30 bg-status-critical/10 p-3 text-xs text-fg">
                  <div className="font-medium text-status-critical">Safe error summary</div>
                  <div className="mt-1 text-fg-secondary">{selected.safeErrorMessage}</div>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2 rounded-md border border-border-subtle bg-elevated/30 px-3 py-2 text-xs">
                <span className="truncate font-mono text-fg-secondary">{selected.executionId}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 shrink-0 gap-1 px-2"
                  onClick={() => void copyExecutionId(selected.executionId)}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy ID
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
