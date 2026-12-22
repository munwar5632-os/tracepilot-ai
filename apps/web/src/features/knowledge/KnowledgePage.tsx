import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { BookOpen, Plus, Search, RefreshCw, Archive, FileText } from 'lucide-react';
import { useParams } from 'react-router-dom';
import type { KnowledgeSearchMode, KnowledgeStatus } from '@tracepilot/shared-types';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { hasPermission, PERMISSIONS } from '@/lib/permissions/permissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LoadingState } from '@/components/feedback/LoadingState';
import { ErrorState } from '@/components/feedback/ErrorState';
import type { WorkspaceRole } from '@/types/domain';
import { knowledgeApi, type KnowledgeDocument } from './knowledge-api';

const busy = (status: KnowledgeStatus) => status === 'PENDING' || status === 'PROCESSING';
function Status({ status }: { status: KnowledgeStatus }) {
  return (
    <Badge
      variant={
        status === 'READY'
          ? 'healthy'
          : status === 'FAILED'
            ? 'critical'
            : busy(status)
              ? 'warning'
              : 'neutral'
      }
    >
      {status}
    </Badge>
  );
}
const failure = (code: string | null) =>
  code === 'STALE_INDEX'
    ? 'Indexing exceeded its recovery window. Reindex to try again.'
    : code === 'INVALID_INDEX_INPUT'
      ? 'The document could not be indexed. Review the text and save a new version.'
      : 'Indexing failed. Check local embedding availability and retry.';
const schema = z.object({
  title: z.string().trim().min(1).max(180),
  category: z.string().trim().min(1).max(80),
  tags: z.string().max(1000),
  content: z.string().trim().min(1).max(60000),
});
type FormValues = z.infer<typeof schema>;

function DocumentEditor({
  workspaceId,
  document,
  initialContent,
  onClose,
  onSaved,
}: {
  workspaceId: string;
  document?: KnowledgeDocument;
  initialContent?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [filename, setFilename] = useState<string>();
  const [fileError, setFileError] = useState('');
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: document?.title ?? '',
      category: document?.category ?? 'troubleshooting',
      tags: document?.tags.join(', ') ?? '',
      content: initialContent ?? '',
    },
  });
  const save = useMutation({
    mutationFn: (values: FormValues) =>
      document
        ? knowledgeApi.update(workspaceId, document.id, values.content)
        : knowledgeApi.create(workspaceId, {
            title: values.title,
            category: values.category,
            tags: values.tags
              .split(',')
              .map((tag) => tag.trim())
              .filter(Boolean),
            content: values.content,
            sourceType: filename?.toLowerCase().endsWith('.md')
              ? 'markdown'
              : filename
                ? 'text'
                : 'paste',
            ...(filename ? { originalFilename: filename } : {}),
          }),
    onSuccess: onSaved,
  });
  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {document ? 'Create a new document version' : 'Add knowledge document'}
          </DialogTitle>
          <DialogDescription>
            Markdown and plain text are indexed locally. Content is sanitized before storage.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
          <label className="block space-y-1 text-sm">
            Title
            <Input {...form.register('title')} readOnly={!!document} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 text-sm">
              Category
              <Input {...form.register('category')} readOnly={!!document} />
            </label>
            <label className="block space-y-1 text-sm">
              Tags (comma-separated)
              <Input {...form.register('tags')} readOnly={!!document} />
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            Load Markdown or text file
            <Input
              type="file"
              accept=".md,.txt,text/plain,text/markdown"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                setFileError('');
                try {
                  if (file.size > 120000 || !/\.(md|txt)$/i.test(file.name)) throw new Error();
                  const content = new TextDecoder('utf-8', { fatal: true }).decode(
                    await file.arrayBuffer(),
                  );
                  if (content.length > 60000) throw new Error();
                  setFilename(file.name);
                  form.setValue('content', content, { shouldValidate: true });
                  if (!document && !form.getValues('title'))
                    form.setValue('title', file.name.replace(/\.(md|txt)$/i, ''));
                } catch {
                  setFileError(
                    'Choose a valid UTF-8 Markdown or plain-text file within 120 KB and 60,000 characters.',
                  );
                }
              }}
            />
          </label>
          {fileError && (
            <p role="alert" className="text-sm text-status-critical">
              {fileError}
            </p>
          )}
          <label className="block space-y-1 text-sm">
            Document content
            <Textarea rows={13} className="font-mono text-xs" {...form.register('content')} />
          </label>
          {Object.values(form.formState.errors).map((error, i) => (
            <p role="alert" className="text-sm text-status-critical" key={i}>
              {error.message}
            </p>
          ))}
          {save.isError && (
            <p role="alert" className="text-sm text-status-critical">
              Unable to save the document. Check permissions, content and size, or retry.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save and index'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function KnowledgeWorkspace({
  workspaceId,
  userId,
  role,
}: {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
}) {
  const queryClient = useQueryClient();
  const key = ['u', userId, 'knowledge', workspaceId, role];
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<KnowledgeSearchMode>('hybrid');
  const [submitted, setSubmitted] = useState<{ query: string; mode: KnowledgeSearchMode } | null>(
    null,
  );
  const [selected, setSelected] = useState<string>();
  const [selectedVersion, setSelectedVersion] = useState<string>();
  const [chunkFilter, setChunkFilter] = useState('');
  const [editor, setEditor] = useState<'create' | 'edit' | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [notice, setNotice] = useState('');
  const list = useQuery({
    queryKey: [...key, 'documents'],
    queryFn: ({ signal }) => knowledgeApi.list(workspaceId, signal),
    refetchInterval: (q) => (q.state.data?.data.some((doc) => busy(doc.status)) ? 4000 : false),
  });
  const documents = list.data?.data ?? [];
  const doc = documents.find((item) => item.id === selected);
  const versions = useQuery({
    queryKey: [...key, 'versions', doc?.id],
    queryFn: ({ signal }) => knowledgeApi.versions(workspaceId, doc!.id, signal),
    enabled: !!doc,
    refetchInterval: doc && busy(doc.status) ? 4000 : false,
  });
  const version =
    versions.data?.data.find((v) => v.id === (selectedVersion ?? doc?.activeVersionId)) ??
    versions.data?.data[0];
  const chunks = useQuery({
    queryKey: [...key, 'chunks', doc?.id, version?.id],
    queryFn: ({ signal }) => knowledgeApi.chunks(workspaceId, doc!.id, version!.id, signal),
    enabled: !!doc && version?.status === 'READY',
  });
  const latest = versions.data?.data[0];
  const content = useQuery({
    queryKey: [...key, 'content', doc?.id, latest?.id],
    queryFn: ({ signal }) => knowledgeApi.version(workspaceId, doc!.id, latest!.id, signal),
    enabled: editor === 'edit' && !!doc && !!latest,
  });
  const results = useQuery({
    queryKey: [...key, 'search', submitted],
    queryFn: ({ signal }) =>
      knowledgeApi.search(workspaceId, submitted!.query, submitted!.mode, signal),
    enabled: !!submitted,
    retry: false,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: key });
  const action = useMutation({
    mutationFn: (kind: 'archive' | 'reindex') => knowledgeApi.action(workspaceId, doc!.id, kind),
    onSuccess: (_, kind) => {
      setNotice(kind === 'archive' ? 'Document archived.' : 'Reindexing requested.');
      if (kind === 'archive') setSelected(undefined);
      setConfirmArchive(false);
      refresh();
    },
  });
  const choose = (id: string, versionId?: string) => {
    setSelected(id);
    setSelectedVersion(versionId);
    setChunkFilter('');
    setEditor(null);
  };
  const visible = documents.filter((item) =>
    `${item.title} ${item.category} ${item.tags.join(' ')}`
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-ai-purple" /> Knowledge Base
          </h1>
          <p className="mt-1 text-sm text-fg-secondary">
            Workspace troubleshooting documents and searchable runbook excerpts.
          </p>
        </div>
        {hasPermission(role, PERMISSIONS.KNOWLEDGE_CREATE) && (
          <Button onClick={() => setEditor('create')}>
            <Plus className="h-4 w-4" /> Add document
          </Button>
        )}
      </header>
      {notice && (
        <p
          role="status"
          className="rounded border border-border-subtle p-3 text-sm text-brand-mint"
        >
          {notice}
        </p>
      )}
      <Card>
        <CardContent className="pt-4 space-y-3">
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (search.trim()) setSubmitted({ query: search.trim(), mode });
            }}
          >
            <Input
              aria-label="Search runbook content"
              placeholder="Search runbook content, e.g. PostgreSQL pool exhaustion"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              maxLength={1000}
            />
            <select
              aria-label="Search mode"
              className="h-10 rounded-md border border-border-subtle bg-surface px-3 text-sm"
              value={mode}
              onChange={(e) => setMode(e.target.value as KnowledgeSearchMode)}
            >
              <option value="hybrid">Hybrid</option>
              <option value="semantic">Semantic</option>
              <option value="keyword">Keyword</option>
            </select>
            <Button type="submit" disabled={!search.trim() || results.isFetching}>
              <Search className="h-4 w-4" /> Search
            </Button>
            {submitted && (
              <Button type="button" variant="outline" onClick={() => setSubmitted(null)}>
                Clear
              </Button>
            )}
          </form>
          {submitted &&
            (results.isFetching ? (
              <LoadingState label="Searching knowledge" rows={2} />
            ) : results.isError ? (
              <ErrorState
                title="Search unavailable"
                description="Check local embedding availability, or try keyword search."
                onRetry={() => void results.refetch()}
              />
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-fg-muted">
                  {results.data?.data.items.length ?? 0} matching excerpts ·{' '}
                  {results.data?.data.durationMs ?? 0} ms
                </p>
                {results.data?.data.items.map((match) => (
                  <button
                    key={match.chunkId}
                    className="block w-full rounded border border-border-subtle p-3 text-left hover:bg-elevated"
                    onClick={() => {
                      choose(match.documentId, match.versionId);
                      setChunkFilter(match.text);
                    }}
                  >
                    <p className="text-sm font-medium">
                      {match.title} · {match.heading ?? 'Content'}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-fg-secondary whitespace-pre-wrap">
                      {match.text}
                    </p>
                  </button>
                ))}
                {results.data?.data.items.length === 0 && (
                  <p className="text-sm text-fg-muted">No relevant runbook excerpts found.</p>
                )}
              </div>
            ))}
        </CardContent>
      </Card>
      <div className="grid grid-cols-[minmax(310px,0.85fr)_minmax(0,1.4fr)] gap-4 items-start">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Documents · {documents.length}</CardTitle>
            <Input
              aria-label="Filter documents"
              placeholder="Filter titles, categories or tags"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </CardHeader>
          <CardContent className="space-y-2">
            {list.isLoading ? (
              <LoadingState label="Loading documents" rows={4} />
            ) : list.isError ? (
              <ErrorState
                title="Documents unavailable"
                description="Check workspace access and try again."
                onRetry={refresh}
              />
            ) : visible.length === 0 ? (
              <p className="text-sm text-fg-muted">
                {documents.length
                  ? 'No matching documents.'
                  : 'Add a troubleshooting runbook to start building this workspace’s knowledge.'}
              </p>
            ) : (
              visible.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => choose(item.id)}
                  className={[
                    'w-full text-left rounded-md border p-3 space-y-1.5 hover:bg-elevated',
                    selected === item.id
                      ? 'border-brand-mint/60 bg-elevated'
                      : 'border-border-subtle',
                  ].join(' ')}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium">{item.title}</span>
                    <Status status={item.status} />
                  </div>
                  <div className="flex justify-between gap-2 text-xs text-fg-muted">
                    <span>{item.category}</span>
                    <span>v{item.latestVersion}</span>
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{doc?.title ?? 'Document details'}</CardTitle>
            {doc && (
              <div className="flex flex-wrap gap-2 items-center">
                <Status status={doc.status} />
                <span className="text-xs text-fg-muted">
                  Version {doc.latestVersion} ·{' '}
                  {doc.projectId ? 'Project scoped' : 'Workspace-wide'}
                </span>
              </div>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {!doc ? (
              <div className="py-12 text-center text-fg-muted">
                <FileText className="mx-auto h-8 w-8 mb-3" />
                <p className="text-sm">
                  Select a document or search result to inspect its versions and chunks.
                </p>
              </div>
            ) : (
              <>
                {doc.description && <p className="text-sm text-fg-secondary">{doc.description}</p>}
                {doc.status === 'FAILED' && (
                  <p role="alert" className="text-sm text-status-critical">
                    {failure(doc.failureCode)}
                  </p>
                )}
                {busy(doc.status) && (
                  <p role="status" className="text-sm text-fg-muted">
                    Indexing is in progress.{' '}
                    {doc.activeVersionId && 'The previous ready version remains searchable.'}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {hasPermission(role, PERMISSIONS.KNOWLEDGE_UPDATE) && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy(doc.status) || !latest}
                      onClick={() => setEditor('edit')}
                    >
                      Edit content
                    </Button>
                  )}
                  {hasPermission(role, PERMISSIONS.KNOWLEDGE_REINDEX) && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy(doc.status) || action.isPending}
                      onClick={() => action.mutate('reindex')}
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Reindex
                    </Button>
                  )}
                  {hasPermission(role, PERMISSIONS.KNOWLEDGE_ARCHIVE) && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={action.isPending}
                      onClick={() => setConfirmArchive(true)}
                    >
                      <Archive className="h-3.5 w-3.5" /> Archive
                    </Button>
                  )}
                </div>
                {action.isError && (
                  <p role="alert" className="text-sm text-status-critical">
                    The action failed. Refresh the document and retry.
                  </p>
                )}
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Version history</h3>
                  {versions.isLoading ? (
                    <LoadingState label="Loading versions" rows={2} />
                  ) : versions.isError ? (
                    <ErrorState
                      title="Versions unavailable"
                      description="Retry loading document history."
                      onRetry={() => void versions.refetch()}
                    />
                  ) : (
                    versions.data?.data.map((v) => (
                      <button
                        key={v.id}
                        onClick={() => {
                          setSelectedVersion(v.id);
                          setChunkFilter('');
                        }}
                        className={`flex w-full items-center justify-between gap-2 border rounded p-2 text-xs ${version?.id === v.id ? 'border-brand-mint/60' : 'border-border-subtle'}`}
                      >
                        <span>
                          v{v.version} · {new Date(v.createdAt).toLocaleString()}{' '}
                          {v.id === doc.activeVersionId && '· Active'}
                        </span>
                        <Status status={v.status} />
                      </button>
                    ))
                  )}
                </div>
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    Indexed chunks{' '}
                    {version?.status === 'READY' && `· ${chunks.data?.data.length ?? 0}`}
                  </h3>
                  {version?.status !== 'READY' ? (
                    <p className="text-sm text-fg-muted">
                      Chunks are available once this version is ready.
                    </p>
                  ) : (
                    <>
                      <Input
                        aria-label="Filter indexed chunks"
                        placeholder="Find text within this version"
                        value={chunkFilter}
                        onChange={(e) => setChunkFilter(e.target.value)}
                      />
                      {chunks.isLoading ? (
                        <LoadingState label="Loading chunks" rows={2} />
                      ) : chunks.isError ? (
                        <ErrorState
                          title="Chunks unavailable"
                          description="Retry retrieving the indexed version."
                          onRetry={() => void chunks.refetch()}
                        />
                      ) : (
                        chunks.data?.data
                          .filter((chunk) =>
                            `${chunk.heading ?? ''} ${chunk.text}`
                              .toLowerCase()
                              .includes(chunkFilter.toLowerCase()),
                          )
                          .map((chunk) => (
                            <article
                              key={chunk.id}
                              className="rounded border border-border-subtle p-3"
                            >
                              <div className="flex justify-between gap-2 text-xs text-fg-muted">
                                <span>
                                  #{chunk.chunkIndex + 1} · {chunk.heading ?? 'Content'}
                                </span>
                                <span>{chunk.tokenCount} tokens</span>
                              </div>
                              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-fg-secondary">
                                {chunk.text}
                              </p>
                            </article>
                          ))
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
      {editor === 'create' && (
        <DocumentEditor
          workspaceId={workspaceId}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            setNotice('Document saved and queued for indexing.');
            refresh();
          }}
        />
      )}
      {editor === 'edit' && doc && content.data && (
        <DocumentEditor
          workspaceId={workspaceId}
          document={doc}
          initialContent={content.data.data.content}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            setNotice('New version queued for indexing.');
            refresh();
          }}
        />
      )}
      {editor === 'edit' && !content.data && (
        <Dialog open onOpenChange={(open) => !open && setEditor(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Loading document content</DialogTitle>
              <DialogDescription>Retrieve the latest sanitized version.</DialogDescription>
            </DialogHeader>
            {content.isError ? (
              <ErrorState
                title="Content unavailable"
                description="Retry loading the version."
                onRetry={() => void content.refetch()}
              />
            ) : (
              <LoadingState label="Loading content" rows={3} />
            )}
          </DialogContent>
        </Dialog>
      )}
      {confirmArchive && doc && (
        <Dialog open onOpenChange={setConfirmArchive}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Archive {doc.title}?</DialogTitle>
              <DialogDescription>
                Archived documents are excluded from new retrieval. Historical versions and
                investigation citations are preserved.
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirmArchive(false)}>
                Cancel
              </Button>
              <Button disabled={action.isPending} onClick={() => action.mutate('archive')}>
                Archive document
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export default function KnowledgePage() {
  const { workspaceId = '' } = useParams();
  const { user } = useAuth();
  const { workspaces, workspacesQuery } = useWorkspaceContext();
  const role = workspaces.find((workspace) => workspace.id === workspaceId)?.role;
  if (workspacesQuery.isLoading) return <LoadingState label="Loading workspace" rows={3} />;
  if (!user || !role || !hasPermission(role, PERMISSIONS.KNOWLEDGE_READ))
    return (
      <ErrorState
        title="Knowledge base unavailable"
        description="You do not have access to this workspace."
      />
    );
  return (
    <KnowledgeWorkspace
      key={`${user.id}:${workspaceId}:${role}`}
      workspaceId={workspaceId}
      userId={user.id}
      role={role}
    />
  );
}
