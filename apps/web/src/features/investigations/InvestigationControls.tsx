import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Sparkles, Clock3, ArrowUpRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import type { IncidentScope } from '@/features/incidents/api/incidents.api';
import {
  investigationsApi,
  canPollInvestigation,
  investigationPath,
  type InvestigationSummary,
} from './investigations-api';
import { duration, timestamp } from './investigation-format';
import { useCreateInvestigation } from './use-create-investigation';
import { active, investigationKey, useInvestigationUpdates } from './use-investigations';

export function InvestigationBadge({ status }: { status: InvestigationSummary['status'] }) {
  return (
    <Badge
      variant={
        status === 'COMPLETED'
          ? 'healthy'
          : status === 'FAILED'
            ? 'critical'
            : active(status)
              ? 'ai'
              : 'neutral'
      }
    >
      {status}
    </Badge>
  );
}
const ERRORS: Record<string, string> = {
  PROVIDER_TIMEOUT: 'The local model exceeded its inference time limit.',
  AI_DISABLED: 'Local AI investigation is disabled.',
  MODEL_NOT_FOUND: 'The configured local model is missing.',
  PROVIDER_UNAVAILABLE: 'The local AI service is unavailable.',
  PROVIDER_BUSY: 'The local model is busy.',
  INVALID_MODEL_OUTPUT: 'The model response failed structured validation.',
  INVALID_EVIDENCE_REFERENCE: 'The model returned invalid evidence citations.',
  STALE_JOB: 'The investigation expired before completion.',
  INTERNAL_AUTH_FAILED: 'The AI service could not authorize the analysis.',
};
export function InvestigationActivity({ item }: { item: InvestigationSummary }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active(item.status)) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [item.status]);
  if (!active(item.status)) return null;
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-md border border-ai-purple/30 bg-ai-purple/10 p-3 text-sm"
    >
      <Spinner label="Local AI analysis running" />
      <div>
        <p className="font-medium text-fg">
          {item.status === 'QUEUED' ? 'Waiting for local AI' : 'Local AI analysis is running'}
        </p>
        <p className="text-xs text-fg-secondary">
          Elapsed {Math.max(0, Math.floor((now - new Date(item.createdAt).getTime()) / 1000))}s. You
          can leave this page and return.
        </p>
      </div>
    </div>
  );
}
export function InvestigationFailure({ item }: { item: InvestigationSummary }) {
  if (item.status !== 'FAILED') return null;
  return (
    <ErrorState
      title="Investigation failed"
      description={
        ERRORS[item.errorCode ?? ''] ??
        'The analysis could not be completed. A new investigation can be requested.'
      }
    />
  );
}

export function IncidentInvestigations({
  scope,
  incidentId,
  userId,
  canCreate,
}: {
  scope: IncidentScope;
  incidentId: string;
  userId: string;
  canCreate: boolean;
}) {
  const query = useQuery({
    queryKey: [...investigationKey(userId, scope), 'incident', incidentId, canCreate],
    queryFn: ({ signal }) => investigationsApi.incident(scope, incidentId, signal),
    enabled: Boolean(userId && incidentId),
    refetchInterval: (q) =>
      canPollInvestigation(q.state.error) && q.state.data?.data.items.some((i) => active(i.status))
        ? 3500
        : false,
  });
  useInvestigationUpdates(userId, scope, Boolean(userId));
  const mutation = useCreateInvestigation(scope, userId, incidentId);
  const items = (query.data?.data.items ?? []).filter(
    (item) => canCreate || item.status === 'COMPLETED',
  );
  const latest = items[0];
  const pending = items.some((i) => active(i.status));
  const changed =
    latest &&
    query.data?.data.currentFingerprint &&
    latest.evidenceFingerprint !== query.data.data.currentFingerprint;
  return (
    <section
      aria-label="AI investigations"
      className="space-y-3 rounded-lg border border-ai-purple/25 bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-ai-purple" /> AI investigation
        </h3>
        {canCreate && (
          <Button
            size="sm"
            disabled={pending || mutation.isPending || query.isLoading || query.isError}
            onClick={() => mutation.mutate()}
          >
            <Sparkles className="h-4 w-4" />
            {latest?.status === 'FAILED' ? 'Retry AI investigation' : 'Investigate with AI'}
          </Button>
        )}
      </div>
      {query.isLoading ? (
        <LoadingState label="Loading investigations" rows={2} />
      ) : query.isError ? (
        <ErrorState
          description="Unable to retrieve investigation history."
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <p className="text-xs text-fg-secondary">
          {canCreate
            ? 'Analyze preserved incident evidence with the local AI model.'
            : 'No completed AI investigations yet.'}
        </p>
      ) : (
        <>
          {latest && <InvestigationActivity item={latest} />}
          {latest && <InvestigationFailure item={latest} />}
          {changed && (
            <p className="text-xs text-status-warning">
              Incident evidence has changed since the latest investigation.
            </p>
          )}
          <div className="space-y-2">
            {items.map((item, index) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 border-t border-border-subtle pt-2"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <InvestigationBadge status={item.status} />
                    {index === 0 && <span className="text-xs text-fg-muted">Latest</span>}
                    <span className="font-mono text-xs">{item.modelName}</span>
                  </div>
                  <p className="mt-1 flex items-center gap-1 text-xs text-fg-muted">
                    <Clock3 className="h-3 w-3" />
                    {timestamp(item.createdAt)} · {duration(item.durationMs)}
                  </p>
                </div>
                <Link
                  className="flex shrink-0 items-center gap-1 text-xs font-medium text-ai-purple hover:underline"
                  to={investigationPath(scope, incidentId, item.id)}
                >
                  {item.status === 'COMPLETED' ? 'View AI analysis' : 'View status'}
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
