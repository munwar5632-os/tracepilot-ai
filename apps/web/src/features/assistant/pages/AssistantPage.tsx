import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Bot,
  ChevronDown,
  ChevronRight,
  Edit2,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  User,
  Wrench,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { LoadingState } from '@/components/feedback/LoadingState';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { PERMISSIONS, hasPermission } from '@/lib/permissions/permissions';
import {
  assistantApi,
  type AssistantCitation,
  type AssistantMessageDto,
  type AssistantScope,
  type AssistantToolSummary,
} from '../api/assistant.api';
import { SafeMarkdown } from '../components/SafeMarkdown';

const SUGGESTED_QUESTIONS = [
  'Why is my Orders API unhealthy?',
  'Show recent application errors.',
  'Explain the latest incident.',
  'What caused the PostgreSQL connection issue?',
  'What does the troubleshooting runbook recommend?',
  'Compare recent service health observations.',
  'What evidence supports the previous investigation?',
];

function citationHref(scope: AssistantScope, citation: AssistantCitation): string {
  const envBase = `/workspaces/${scope.workspaceId}/projects/${scope.projectId}/environments/${scope.environmentId}`;
  switch (citation.type) {
    case 'SERVICE':
    case 'HEALTH':
      return citation.refId ? `${envBase}/services/${citation.refId}` : `${envBase}/monitoring`;
    case 'LOG':
      return `${envBase}/logs`;
    case 'METRIC':
      return `${envBase}/metrics`;
    case 'INCIDENT':
      return `${envBase}/incidents`;
    case 'INVESTIGATION':
      return `${envBase}/investigations`;
    case 'KNOWLEDGE':
      return `/workspaces/${scope.workspaceId}/knowledge`;
    default:
      return `${envBase}/monitoring`;
  }
}

function ToolSummariesPanel({ summaries }: { summaries: AssistantToolSummary[] }) {
  const [open, setOpen] = useState(false);
  if (!summaries.length) return null;

  return (
    <div className="mt-2 rounded-md border border-[var(--tp-border)] bg-[var(--tp-bg-canvas)] text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]"
      >
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Wrench className="h-3.5 w-3.5" />
          Read-only MCP tools ({summaries.length})
        </span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>
      {open ? (
        <div className="space-y-1 border-t border-[var(--tp-border)] px-2.5 py-2">
          {summaries.map((s, idx) => (
            <div key={`${s.tool}-${idx}`} className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-[var(--tp-text-primary)]">{s.tool}</span>
              <span className="inline-flex items-center gap-2 text-[11px] text-[var(--tp-text-secondary)]">
                <span
                  className={
                    s.status === 'OK'
                      ? 'font-medium text-emerald-500'
                      : s.status === 'TIMEOUT'
                        ? 'font-medium text-amber-500'
                        : 'font-medium text-red-500'
                  }
                >
                  {s.status}
                </span>
                <span>{s.durationMs}ms</span>
                {s.resultChars > 0 ? <span>{s.resultChars} chars</span> : null}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function MessageBubble({
  message,
  scope,
  onRetry,
}: {
  message: AssistantMessageDto;
  scope: AssistantScope;
  onRetry?: () => void;
}) {
  const isUser = message.role === 'USER';

  return (
    <div className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser ? (
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--tp-border)] bg-[var(--tp-bg-surface)] text-[var(--tp-accent)]">
          <Bot className="h-4 w-4" />
        </div>
      ) : null}
      <div
        className={`max-w-[82%] rounded-xl border px-3.5 py-2.5 ${
          isUser
            ? 'border-[var(--tp-accent)]/30 bg-[var(--tp-accent)]/10 text-[var(--tp-text-primary)]'
            : message.status === 'FAILED'
              ? 'border-red-500/40 bg-red-500/5 text-[var(--tp-text-primary)]'
              : 'border-[var(--tp-border)] bg-[var(--tp-bg-surface)] text-[var(--tp-text-primary)]'
        }`}
      >
        <div className="mb-1 flex items-center gap-2 text-[11px] text-[var(--tp-text-secondary)]">
          <span className="font-medium text-[var(--tp-text-primary)]">
            {isUser ? 'You' : 'TracePilot Assistant'}
          </span>
          {message.intent ? (
            <Badge variant="ai" className="px-1.5 py-0 text-[10px]">
              {message.intent}
            </Badge>
          ) : null}
          {message.durationMs ? <span>{Math.round(message.durationMs / 100) / 10}s</span> : null}
        </div>

        {isUser ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{message.content}</p>
        ) : (
          <SafeMarkdown content={message.content} />
        )}

        {message.status === 'FAILED' ? (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-500">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5" />
              {message.errorMessage || message.errorCode || 'Generation failed'}
            </span>
            {onRetry ? (
              <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={onRetry}>
                <RefreshCw className="mr-1 h-3 w-3" />
                Retry
              </Button>
            ) : null}
          </div>
        ) : null}

        {!isUser && message.citations?.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {message.citations.map((c) => (
              <Link
                key={c.id}
                to={citationHref(scope, c)}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--tp-border)] bg-[var(--tp-bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--tp-text-secondary)] transition-colors hover:border-[var(--tp-accent)]/50 hover:text-[var(--tp-text-primary)]"
              >
                <BookOpen className="h-3 w-3 text-[var(--tp-accent)]" />
                <span className="font-mono font-semibold text-[var(--tp-text-primary)]">
                  [{c.id}]
                </span>
                <span className="max-w-[200px] truncate">{c.label}</span>
                <ExternalLink className="h-2.5 w-2.5 opacity-60" />
              </Link>
            ))}
          </div>
        ) : null}

        {!isUser ? <ToolSummariesPanel summaries={message.toolSummaries ?? []} /> : null}
      </div>
      {isUser ? (
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--tp-border)] bg-[var(--tp-bg-muted)] text-[var(--tp-text-secondary)]">
          <User className="h-4 w-4" />
        </div>
      ) : null}
    </div>
  );
}

export default function AssistantPage() {
  const params = useParams<{
    workspaceId: string;
    projectId: string;
    environmentId: string;
  }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { activeWorkspace, activeProject, activeEnvironment } = useWorkspaceContext();
  const canCreate = hasPermission(activeWorkspace?.role, PERMISSIONS.AI_INVESTIGATION_CREATE);

  const scope = useMemo<AssistantScope | null>(() => {
    if (!params.workspaceId || !params.projectId || !params.environmentId) return null;
    return {
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      environmentId: params.environmentId,
    };
  }, [params.workspaceId, params.projectId, params.environmentId]);

  const incidentIdParam = searchParams.get('incidentId') ?? undefined;
  const [selectedId, setSelectedId] = useState<string | null>(
    searchParams.get('conversationId') ?? null,
  );
  const [filterText, setFilterText] = useState('');
  const [draft, setDraft] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [pendingAbort, setPendingAbort] = useState<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const conversationsQuery = useQuery({
    queryKey: ['assistant-conversations', scope, incidentIdParam],
    enabled: Boolean(scope),
    queryFn: ({ signal }) => assistantApi.listConversations(scope!, incidentIdParam, signal),
  });

  const conversations = useMemo(() => {
    const rows = conversationsQuery.data?.data.conversations ?? [];
    if (!filterText.trim()) return rows;
    const q = filterText.trim().toLowerCase();
    return rows.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversationsQuery.data, filterText]);

  const detailQuery = useQuery({
    queryKey: ['assistant-conversation', scope, selectedId],
    enabled: Boolean(scope && selectedId),
    queryFn: ({ signal }) => assistantApi.getConversation(scope!, selectedId!, signal),
  });

  const activeConversation = detailQuery.data?.data.conversation ?? null;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [activeConversation?.messages.length, pendingAbort]);

  const createMutation = useMutation({
    mutationFn: (opts: { incidentId?: string }) => assistantApi.createConversation(scope!, opts),
    onSuccess: (res) => {
      const conv = res.data.conversation;
      setSelectedId(conv.id);
      setFollowUps([]);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('conversationId', conv.id);
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ['assistant-conversations', scope] });
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      assistantApi.renameConversation(scope!, id, title),
    onSuccess: () => {
      setRenamingId(null);
      void queryClient.invalidateQueries({ queryKey: ['assistant-conversations', scope] });
      void queryClient.invalidateQueries({ queryKey: ['assistant-conversation', scope] });
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => assistantApi.archiveConversation(scope!, id),
    onSuccess: (_res, id) => {
      if (selectedId === id) setSelectedId(null);
      void queryClient.invalidateQueries({ queryKey: ['assistant-conversations', scope] });
    },
  });

  const sendMutation = useMutation({
    mutationFn: async ({ conversationId, text }: { conversationId: string; text: string }) => {
      const ctrl = new AbortController();
      setPendingAbort(ctrl);
      try {
        return await assistantApi.sendMessage(scope!, conversationId, text, ctrl.signal);
      } finally {
        setPendingAbort(null);
      }
    },
    onSuccess: (res) => {
      setFollowUps(res.data.followUpSuggestions ?? []);
      void queryClient.invalidateQueries({ queryKey: ['assistant-conversations', scope] });
      void queryClient.invalidateQueries({
        queryKey: ['assistant-conversation', scope, selectedId],
      });
    },
  });

  const handleSend = async (rawText?: string) => {
    const text = (rawText ?? draft).trim();
    if (!text || !scope || !canCreate || sendMutation.isPending) return;
    setDraft('');

    let convId = selectedId;
    if (!convId) {
      const created = await createMutation.mutateAsync({ incidentId: incidentIdParam });
      convId = created.data.conversation.id;
    }
    sendMutation.mutate({ conversationId: convId, text });
  };

  const handleCancel = async () => {
    pendingAbort?.abort();
    if (scope && selectedId) {
      await assistantApi.cancelMessage(scope, selectedId).catch(() => undefined);
    }
  };

  if (!scope) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12">
        <LoadingState label="Resolving environment context…" rows={3} />
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-5rem)] min-h-[560px] overflow-hidden rounded-xl border border-[var(--tp-border)] bg-[var(--tp-bg-surface)]">
      {/* Left conversation history sidebar */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-[var(--tp-border)] bg-[var(--tp-bg-canvas)]">
        <div className="border-b border-[var(--tp-border)] p-3">
          <Button
            className="w-full justify-start gap-2"
            size="sm"
            disabled={!canCreate || createMutation.isPending}
            onClick={() => createMutation.mutate({ incidentId: incidentIdParam })}
          >
            <MessageSquarePlus className="h-4 w-4" />
            New conversation
          </Button>
          <div className="relative mt-2">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--tp-text-secondary)]" />
            <Input
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter conversations…"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {conversationsQuery.isLoading ? (
            <LoadingState label="Loading history…" rows={3} />
          ) : conversations.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-[var(--tp-text-secondary)]">
              No conversations yet. Start a new chat to ask about services, logs, metrics, or
              incidents.
            </p>
          ) : (
            conversations.map((conv) => {
              const active = conv.id === selectedId;
              return (
                <div
                  key={conv.id}
                  className={`group rounded-lg border px-2.5 py-2 transition-colors ${
                    active
                      ? 'border-[var(--tp-accent)]/40 bg-[var(--tp-accent)]/10'
                      : 'border-transparent hover:bg-[var(--tp-bg-surface)]'
                  }`}
                >
                  {renamingId === conv.id ? (
                    <form
                      className="flex gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (renameValue.trim()) {
                          renameMutation.mutate({ id: conv.id, title: renameValue.trim() });
                        }
                      }}
                    >
                      <Input
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        className="h-7 text-xs"
                        autoFocus
                      />
                      <Button type="submit" size="sm" className="h-7 px-2 text-xs">
                        Save
                      </Button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(conv.id);
                        setFollowUps([]);
                      }}
                      className="w-full text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-1 text-xs font-medium text-[var(--tp-text-primary)]">
                          {conv.title}
                        </span>
                        {canCreate ? (
                          <span className="hidden items-center gap-0.5 group-hover:inline-flex">
                            <span
                              role="button"
                              tabIndex={0}
                              aria-label="Rename conversation"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRenamingId(conv.id);
                                setRenameValue(conv.title);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.stopPropagation();
                                  setRenamingId(conv.id);
                                  setRenameValue(conv.title);
                                }
                              }}
                              className="rounded p-0.5 text-[var(--tp-text-secondary)] hover:text-[var(--tp-text-primary)]"
                            >
                              <Edit2 className="h-3 w-3" />
                            </span>
                            <span
                              role="button"
                              tabIndex={0}
                              aria-label="Archive conversation"
                              onClick={(e) => {
                                e.stopPropagation();
                                archiveMutation.mutate(conv.id);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.stopPropagation();
                                  archiveMutation.mutate(conv.id);
                                }
                              }}
                              className="rounded p-0.5 text-[var(--tp-text-secondary)] hover:text-red-500"
                            >
                              <Archive className="h-3 w-3" />
                            </span>
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-[var(--tp-text-secondary)]">
                        <span>{conv._count.messages} msgs</span>
                        {conv.incidentId ? (
                          <Badge variant="warning" className="px-1 py-0 text-[9px]">
                            Incident
                          </Badge>
                        ) : null}
                      </div>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main chat panel */}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-[var(--tp-border)] bg-[var(--tp-bg-surface)] px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 text-[var(--tp-accent)]" />
            <h1 className="text-sm font-semibold text-[var(--tp-text-primary)]">
              {activeConversation?.title || 'AI Assistant'}
            </h1>
            <Badge variant="neutral" className="text-[10px]">
              {activeWorkspace?.name ?? 'Workspace'} / {activeProject?.name ?? 'Project'} /{' '}
              {activeEnvironment?.name ?? 'Env'}
            </Badge>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--tp-text-secondary)]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            Read-only MCP · Local qwen3:4b
          </span>
        </header>

        <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!activeConversation || activeConversation.messages.length === 0 ? (
            <div className="mx-auto flex max-w-2xl flex-col items-center py-8 text-center">
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--tp-border)] bg-[var(--tp-bg-canvas)] text-[var(--tp-accent)]">
                <Bot className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-[var(--tp-text-primary)]">
                Ask TracePilot about this environment
              </h2>
              <p className="mt-1 max-w-lg text-xs text-[var(--tp-text-secondary)]">
                Answers are grounded in authorized read-only MCP telemetry and workspace runbooks,
                with verified citations separating observed facts, hypotheses, and recommended
                checks.
              </p>
              <div className="mt-5 grid w-full grid-cols-2 gap-2 text-left">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={!canCreate || sendMutation.isPending}
                    onClick={() => void handleSend(q)}
                    className="rounded-lg border border-[var(--tp-border)] bg-[var(--tp-bg-canvas)] px-3 py-2 text-xs text-[var(--tp-text-primary)] transition-colors hover:border-[var(--tp-accent)]/50 hover:bg-[var(--tp-accent)]/5 disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            activeConversation.messages.map((msg) => (
              <MessageBubble
                key={msg.id}
                message={msg}
                scope={scope}
                onRetry={
                  msg.status === 'FAILED'
                    ? () => {
                        const prevUser = [...activeConversation.messages]
                          .reverse()
                          .find((m) => m.role === 'USER');
                        if (prevUser) void handleSend(prevUser.content);
                      }
                    : undefined
                }
              />
            ))
          )}

          {sendMutation.isPending ? (
            <div className="flex items-center gap-3 rounded-xl border border-[var(--tp-border)] bg-[var(--tp-bg-canvas)] px-3.5 py-2.5 text-xs text-[var(--tp-text-secondary)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--tp-accent)]" />
              <span>Querying authorized MCP tools and local qwen3:4b…</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="ml-auto h-6 gap-1 px-2 text-xs"
                onClick={() => void handleCancel()}
              >
                <Square className="h-3 w-3" />
                Stop
              </Button>
            </div>
          ) : null}

          {followUps.length > 0 && !sendMutation.isPending ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {followUps.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => void handleSend(f)}
                  className="rounded-full border border-[var(--tp-border)] bg-[var(--tp-bg-canvas)] px-3 py-1 text-[11px] text-[var(--tp-text-secondary)] hover:border-[var(--tp-accent)]/50 hover:text-[var(--tp-text-primary)]"
                >
                  {f}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Composer */}
        <div className="border-t border-[var(--tp-border)] bg-[var(--tp-bg-surface)] p-3">
          {!canCreate ? (
            <p className="text-center text-xs text-[var(--tp-text-secondary)]">
              Your role has read-only access to conversation history.
            </p>
          ) : (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
            >
              <div className="relative flex-1">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value.slice(0, 2000))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder="Ask about service health, error logs, metrics, incidents, or runbooks…"
                  rows={2}
                  disabled={sendMutation.isPending}
                  className="w-full resize-none rounded-lg border border-[var(--tp-border)] bg-[var(--tp-bg-canvas)] px-3 py-2 text-sm text-[var(--tp-text-primary)] placeholder:text-[var(--tp-text-secondary)] focus:border-[var(--tp-accent)] focus:outline-none disabled:opacity-60"
                />
                <span className="pointer-events-none absolute bottom-1.5 right-2.5 text-[10px] text-[var(--tp-text-secondary)]">
                  {draft.length}/2000
                </span>
              </div>
              <Button
                type="submit"
                size="sm"
                className="h-10 gap-1.5 px-4"
                disabled={!draft.trim() || sendMutation.isPending}
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </Button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
