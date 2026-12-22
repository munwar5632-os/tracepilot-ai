import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Sparkles,
  ListChecks,
  FileSearch,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { incidentsApi, type IncidentScope } from '@/features/incidents/api/incidents.api';
import { PERMISSIONS, hasPermission } from '@/lib/permissions/permissions';
import {
  investigationsApi,
  canPollInvestigation,
  scopePath,
  type EvidenceItem,
  type Investigation,
  type InvestigationResult,
} from './investigations-api';
import {
  InvestigationActivity,
  InvestigationBadge,
  InvestigationFailure,
} from './InvestigationControls';
import { duration, timestamp } from './investigation-format';
import { useCreateInvestigation } from './use-create-investigation';
import { active, investigationKey, useInvestigationUpdates } from './use-investigations';

function Section({
  title,
  description,
  children,
  id,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  id?: string;
}) {
  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <p className="text-xs text-fg-secondary">{description}</p>}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}
function TextList({ items, empty }: { items: string[]; empty: string }) {
  return items.length ? (
    <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-fg-secondary">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-fg-muted">{empty}</p>
  );
}
export function AnalysisContent({
  result,
  onEvidence,
  runbookIds = [],
}: {
  result: InvestigationResult;
  onEvidence: (id: string) => void;
  runbookIds?: string[];
}) {
  const inlineRunbooks = (text: string) =>
    text.split(/(\bK\d{3}\b)/g).map((part, index) =>
      runbookIds.includes(part) ? (
        <button
          key={index}
          type="button"
          onClick={() => onEvidence(part)}
          className="font-mono text-ai-purple underline"
          aria-label={`Inspect runbook ${part}`}
        >
          {part}
        </button>
      ) : (
        part
      ),
    );
  const citations = (ids: string[]) => (
    <span className="mt-2 flex flex-wrap gap-1.5">
      {ids.map((id) => (
        <button
          key={id}
          type="button"
          onClick={() => onEvidence(id)}
          className="rounded border border-ai-purple/30 bg-ai-purple/10 px-2 py-0.5 font-mono text-xs font-semibold text-ai-purple hover:bg-ai-purple/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai-purple"
          aria-label={id.startsWith('K') ? `Inspect runbook ${id}` : `Inspect evidence ${id}`}
        >
          {id}
        </button>
      ))}
    </span>
  );
  return (
    <div className="space-y-4">
      <Section title="Executive summary">
        <p className="text-sm leading-relaxed text-fg">{result.summary}</p>
        {result.insufficient_evidence && (
          <div
            role="status"
            className="flex gap-2 rounded-md bg-status-warning/10 p-3 text-sm text-status-warning"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            Insufficient evidence to determine a probable root cause.
          </div>
        )}
      </Section>
      <Section
        title="Observed facts"
        description="Observations supported by preserved incident evidence."
        id="observed-facts"
      >
        {result.observed_facts.length ? (
          result.observed_facts.map((fact, i) => (
            <div key={i} className="border-b border-border-subtle pb-3 last:border-0 last:pb-0">
              <p className="text-sm leading-relaxed text-fg">{fact.statement}</p>
              {citations(fact.evidence_ids)}
            </div>
          ))
        ) : (
          <p className="text-sm text-fg-muted">No supported observations returned.</p>
        )}
      </Section>
      <Section
        title="Probable causes"
        description="Hypotheses requiring human verification."
        id="probable-causes"
      >
        {result.probable_causes.length ? (
          result.probable_causes.map((cause, i) => (
            <article key={i} className="rounded-md border border-border-subtle bg-elevated/40 p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-sm font-semibold text-fg">{cause.hypothesis}</h3>
                <Badge
                  variant={
                    cause.confidence === 'HIGH'
                      ? 'ai'
                      : cause.confidence === 'MEDIUM'
                        ? 'warning'
                        : 'neutral'
                  }
                >
                  {cause.confidence} confidence
                </Badge>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-fg-secondary">
                {inlineRunbooks(cause.reasoning)}
              </p>
              {citations(cause.evidence_ids)}
            </article>
          ))
        ) : (
          <p className="text-sm text-fg-muted">
            No probable cause can be supported by the supplied evidence.
          </p>
        )}
      </Section>
      <Section title="Alternative explanations">
        <TextList
          items={result.alternative_explanations}
          empty="No competing explanations returned."
        />
      </Section>
      <Section
        title="Recommended investigation steps"
        description="Informational checks for an engineer to carry out."
        id="recommended-checks"
      >
        {result.recommended_checks.length ? (
          result.recommended_checks.map((check, i) => (
            <article
              key={i}
              className="flex gap-3 border-b border-border-subtle pb-4 last:border-0 last:pb-0"
            >
              <ListChecks className="mt-1 h-4 w-4 shrink-0 text-brand-mint" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{check.action}</h3>
                  <Badge variant={check.priority === 'HIGH' ? 'warning' : 'neutral'}>
                    {check.priority} priority
                  </Badge>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-fg-secondary">{check.reason}</p>
                {citations(check.evidence_ids)}
                {!!check.runbook_ids?.length && (
                  <div className="mt-2 text-xs text-fg-muted">
                    Documentation-informed check{citations(check.runbook_ids)}
                  </div>
                )}
              </div>
            </article>
          ))
        ) : (
          <p className="text-sm text-fg-muted">No recommended checks returned.</p>
        )}
      </Section>
      <Section title="Missing information">
        <TextList items={result.missing_information} empty="No missing information reported." />
      </Section>
      <Section title="Limitations">
        <TextList items={result.limitations} empty="No additional limitations reported." />
        <p className="text-xs text-fg-muted">
          AI hypotheses are generated from the saved evidence and require human verification.
        </p>
      </Section>
    </div>
  );
}
function EvidenceExplorer({
  item,
  investigation,
  scope,
  serviceId,
  onClose,
}: {
  item: EvidenceItem | null;
  investigation: Investigation;
  scope: IncidentScope;
  serviceId?: string;
  onClose: () => void;
}) {
  const snap = investigation.evidenceSnapshot;
  const time = item?.timestamp ? Date.parse(item.timestamp) : NaN;
  const exactItem = item?.type === 'HEALTH_CHECK' || item?.type.startsWith('LOG_');
  const start =
    (!exactItem ? snap.windowStart : null) ??
    (Number.isFinite(time) ? new Date(time - 2 * 60_000).toISOString() : null);
  const end =
    (!exactItem ? snap.windowEnd : null) ??
    (Number.isFinite(time) ? new Date(time + 60_000).toISOString() : null);
  const qs = new URLSearchParams();
  if (serviceId) qs.set('serviceId', serviceId);
  if (start && end) {
    qs.set('range', 'custom');
    qs.set('from', start);
    qs.set('to', end);
  }
  const requestId = item?.requestId ?? item?.content.match(/\(req: ([^)]+)\)/)?.[1];
  const traceId = item?.traceId ?? item?.content.match(/\(trace: ([^)]+)\)/)?.[1];
  const logQs = new URLSearchParams(qs);
  if (requestId) logQs.set('requestId', requestId);
  if (traceId) logQs.set('traceId', traceId);
  return (
    <Dialog
      open={!!item}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSearch className="h-5 w-5 text-ai-purple" /> Evidence {item?.id}
          </DialogTitle>
          <DialogDescription>
            Preserved sanitized snapshot from this investigation.
          </DialogDescription>
        </DialogHeader>
        {item && (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-fg-muted">Type</dt>
                <dd>{item.type.replaceAll('_', ' ')}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Source</dt>
                <dd>{item.source}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Service</dt>
                <dd>{snap.serviceName}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Timestamp</dt>
                <dd>{item.timestamp ? timestamp(item.timestamp) : 'Unavailable'}</dd>
              </div>
              {item.type === 'TRIGGER' && (
                <>
                  <div>
                    <dt className="text-xs text-fg-muted">Observed / threshold</dt>
                    <dd>
                      {snap.observedValue ?? '—'} / {snap.thresholdValue ?? '—'}{' '}
                      {item.unit ?? snap.unit ?? ''}
                    </dd>
                  </div>
                </>
              )}
              {requestId && (
                <div>
                  <dt className="text-xs text-fg-muted">Request ID</dt>
                  <dd className="break-all font-mono text-xs">{requestId}</dd>
                </div>
              )}
              {traceId && (
                <div>
                  <dt className="text-xs text-fg-muted">Trace ID</dt>
                  <dd className="break-all font-mono text-xs">{traceId}</dd>
                </div>
              )}
            </dl>
            <div className="rounded-md border border-border-subtle bg-elevated p-3">
              <p className="mb-2 text-xs font-medium text-fg-muted">Preserved content</p>
              <p className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-fg">
                {item.content}
              </p>
            </div>
            {start && end && serviceId && (
              <div className="space-y-2">
                <p className="text-xs text-fg-muted">
                  Historical window: {timestamp(start)} – {timestamp(end)}. If source telemetry has
                  expired, this snapshot remains available.
                </p>
                <div className="flex flex-wrap gap-3 text-xs text-brand-mint">
                  <Link className="hover:underline" to={`${scopePath(scope)}/logs?${logQs}`}>
                    Related logs <ExternalLink className="inline h-3 w-3" />
                  </Link>
                  <Link className="hover:underline" to={`${scopePath(scope)}/metrics?${qs}`}>
                    Related metrics <ExternalLink className="inline h-3 w-3" />
                  </Link>
                  <Link
                    className="hover:underline"
                    to={`${scopePath(scope)}/services/${serviceId}?${qs}#check-history`}
                  >
                    Related health checks <ExternalLink className="inline h-3 w-3" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function InvestigationDetailPage() {
  const {
    workspaceId = '',
    projectId = '',
    environmentId = '',
    incidentId = '',
    investigationId = '',
  } = useParams();
  const scope = { workspaceId, projectId, environmentId };
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const { workspaces, workspacesQuery } = useWorkspaceContext();
  const role = workspaces.find((w) => w.id === workspaceId)?.role;
  const canCreate = hasPermission(role, PERMISSIONS.AI_INVESTIGATION_CREATE);
  const allowed = Boolean(userId && hasPermission(role, PERMISSIONS.AI_INVESTIGATION_READ));
  const [selected, setSelected] = useState<string | null>(null);
  const query = useQuery({
    queryKey: [...investigationKey(userId, scope), 'detail', role, incidentId, investigationId],
    queryFn: ({ signal }) => investigationsApi.get(scope, incidentId, investigationId, signal),
    enabled: allowed,
    refetchInterval: (q) =>
      canPollInvestigation(q.state.error) && active(q.state.data?.data.investigation.status)
        ? 3500
        : false,
  });
  const incident = useQuery({
    queryKey: ['u', userId, 'incident-detail', scope, incidentId],
    queryFn: ({ signal }) => incidentsApi.getById(scope, incidentId, signal),
    enabled: allowed,
  });
  useInvestigationUpdates(userId, scope, allowed);
  const mutation = useCreateInvestigation(scope, userId, incidentId);
  const item = query.data?.data.investigation;
  const snap = item?.evidenceSnapshot;
  const back = `${scopePath(scope)}/incidents?incidentId=${encodeURIComponent(incidentId)}`;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link
        to={back}
        className="inline-flex items-center gap-2 text-sm text-fg-secondary hover:text-fg"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to incident
      </Link>
      {!workspacesQuery.isLoading && !allowed ? (
        <ErrorState
          title="Investigation unavailable"
          description="You do not have access to this workspace."
        />
      ) : query.isError ? (
        <ErrorState
          title="Investigation unavailable"
          description="This investigation could not be retrieved or is no longer authorized."
          onRetry={() => void query.refetch()}
        />
      ) : !allowed || !item || !snap || (!canCreate && item.status !== 'COMPLETED') ? (
        <LoadingState label="Loading AI investigation" rows={5} />
      ) : (
        <>
          <header className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="ai">
                <Sparkles className="h-3.5 w-3.5" /> AI investigation
              </Badge>
              <InvestigationBadge status={item.status} />
              <Badge
                variant={
                  snap.severity === 'HIGH' || snap.severity === 'CRITICAL' ? 'critical' : 'warning'
                }
              >
                {snap.severity}
              </Badge>
              <Badge variant="neutral">{incident.data?.data.incident.status ?? snap.status}</Badge>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">{snap.title}</h1>
            <p className="text-sm text-fg-secondary">
              {snap.serviceName} · {snap.environmentName} ·{' '}
              <span className="font-mono text-xs">{incidentId.slice(0, 8)}</span>
            </p>
            <dl className="grid grid-cols-4 gap-3 rounded-lg border border-border-subtle bg-surface p-4 text-sm">
              <div>
                <dt className="text-xs text-fg-muted">Model</dt>
                <dd className="mt-1 font-mono">{item.modelName}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Requested by</dt>
                <dd className="mt-1">
                  {query.data?.data.requestedBy ?? item.requestedByUserId.slice(0, 8)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Analysis duration</dt>
                <dd className="mt-1 font-mono">{duration(item.durationMs)}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Requested</dt>
                <dd className="mt-1">{timestamp(item.createdAt)}</dd>
              </div>
            </dl>
          </header>
          <InvestigationActivity item={item} />
          <InvestigationFailure item={item} />
          {item.status === 'FAILED' && canCreate && (
            <Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>
              <Sparkles className="h-4 w-4" />
              Retry AI investigation
            </Button>
          )}
          {item.status === 'COMPLETED' && item.result && (
            <div className="grid grid-cols-[minmax(0,1fr)_240px] items-start gap-5">
              <AnalysisContent
                result={item.result}
                onEvidence={setSelected}
                runbookIds={snap.knowledge?.sources.map((source) => source.id)}
              />
              <aside className="sticky top-20 space-y-3 rounded-lg border border-border-subtle bg-surface p-4">
                <div className="border-b border-border-subtle pb-3 space-y-2">
                  <h2 className="text-sm font-semibold">Runbook sources</h2>
                  {snap.knowledge?.status === 'RETRIEVED' ? (
                    snap.knowledge.sources.map((source) => (
                      <button
                        key={source.id}
                        type="button"
                        className="block w-full rounded p-2 text-left text-xs hover:bg-elevated"
                        onClick={() => setSelected(source.id)}
                      >
                        <span className="font-mono text-ai-purple">{source.id}</span> ·{' '}
                        {source.title}
                        <span className="block text-fg-muted">{source.heading ?? 'Content'}</span>
                      </button>
                    ))
                  ) : (
                    <p className="text-xs text-fg-muted">
                      {snap.knowledge?.status === 'NO_MATCH'
                        ? 'No relevant runbook was retrieved. Analysis uses incident evidence.'
                        : snap.knowledge?.status === 'UNAVAILABLE'
                          ? 'Knowledge retrieval was unavailable. Analysis uses incident evidence.'
                          : 'This historical investigation has no runbook snapshot.'}
                    </p>
                  )}
                </div>
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <FileSearch className="h-4 w-4 text-ai-purple" />
                  Evidence explorer
                </h2>
                <p className="text-xs text-fg-muted">{snap.items.length} preserved observations</p>
                <nav aria-label="Investigation evidence" className="space-y-1">
                  {snap.items.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-elevated focus-visible:ring-2 focus-visible:ring-ai-purple"
                      onClick={() => setSelected(e.id)}
                    >
                      <span className="font-mono text-ai-purple">{e.id}</span>
                      <span className="truncate text-fg-secondary">
                        {e.type.replaceAll('_', ' ')}
                      </span>
                    </button>
                  ))}
                </nav>
                <div className="border-t border-border-subtle pt-3 text-xs text-fg-muted">
                  Citations refer to the saved investigation snapshot.
                </div>
              </aside>
            </div>
          )}
          {item.status === 'CANCELLED' && (
            <p className="rounded-md border border-border-subtle p-4 text-sm">
              This investigation was cancelled.
            </p>
          )}
          <EvidenceExplorer
            item={snap.items.find((e) => e.id === selected) ?? null}
            investigation={item}
            scope={scope}
            serviceId={incident.data?.data.incident.serviceId}
            onClose={() => setSelected(null)}
          />
          {snap.knowledge?.sources
            .filter((source) => source.id === selected)
            .map((source) => (
              <Dialog key={source.id} open onOpenChange={(open) => !open && setSelected(null)}>
                <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>
                      {source.id} · {source.title}
                    </DialogTitle>
                    <DialogDescription>
                      Preserved documentation excerpt used for this investigation. General guidance
                      requires human verification.
                    </DialogDescription>
                  </DialogHeader>
                  <p className="text-sm font-semibold">{source.heading ?? 'Content'}</p>
                  <p className="whitespace-pre-wrap break-words rounded border border-border-subtle bg-elevated p-3 text-sm leading-relaxed">
                    {source.text}
                  </p>
                  <dl className="space-y-2 text-xs text-fg-muted break-all">
                    <div>
                      <dt>Document ID</dt>
                      <dd className="font-mono">{source.documentId}</dd>
                    </div>
                    <div>
                      <dt>Version ID</dt>
                      <dd className="font-mono">{source.versionId}</dd>
                    </div>
                    <div>
                      <dt>Chunk ID</dt>
                      <dd className="font-mono">{source.chunkId}</dd>
                    </div>
                  </dl>
                </DialogContent>
              </Dialog>
            ))}
        </>
      )}
    </div>
  );
}
