import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Layers, Plus, Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { SearchInput } from '@/components/forms/SearchInput';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { workspacesApi } from '@/features/workspaces/api/workspaces.api';
import { CreateWorkspaceDialog } from '@/features/workspaces/components/CreateWorkspaceDialog';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import {
  getRoleBadgeClass,
  hasPermission,
  PERMISSIONS,
  ROLE_LABELS,
} from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { formatDate, getInitials, pluralize } from '@/lib/utils/format';
import { cn } from '@/lib/utils';

export default function WorkspacesPage() {
  const navigate = useNavigate();
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? null;
  const { activeWorkspaceId, selectWorkspace } = useWorkspaceContext();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [createOpen, setCreateOpen] = useState(false);

  const currentCursor = cursorStack[cursorStack.length - 1] ?? null;

  useEffect(() => {
    setCursorStack([null]);
  }, [debouncedSearch]);

  const query = useQuery({
    queryKey: userId
      ? queryKeys.workspaces.list(userId, {
          limit: 12,
          cursor: currentCursor,
          search: debouncedSearch,
        })
      : ['workspaces', 'anon'],
    queryFn: ({ signal }) =>
      workspacesApi.list({
        limit: 12,
        cursor: currentCursor,
        search: debouncedSearch || undefined,
        signal,
      }),
    enabled: Boolean(userId && isVerified),
  });

  const workspaces = query.data?.data ?? [];
  const pagination = query.data?.pagination;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workspaces"
        description="Manage isolated workspaces for your teams, projects, and environments."
        actions={
          <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create workspace
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search workspaces…"
          className="w-full sm:w-72"
        />
        {debouncedSearch ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setSearch('')}>
            Clear filters
          </Button>
        ) : null}
      </div>

      {query.isLoading ? (
        <LoadingState label="Loading workspaces…" rows={4} />
      ) : query.isError ? (
        <ErrorState
          title="Could not load workspaces"
          description={getDomainErrorMessage(query.error)}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : workspaces.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={debouncedSearch ? 'No matching workspaces' : 'Create your first workspace'}
          description={
            debouncedSearch
              ? 'No accessible workspaces matched your search.'
              : 'Workspaces isolate projects, environments, members, and activity logs.'
          }
          action={
            debouncedSearch ? (
              <Button type="button" variant="outline" onClick={() => setSearch('')}>
                Clear search
              </Button>
            ) : (
              <Button type="button" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create workspace
              </Button>
            )
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {workspaces.map((ws) => {
              const isCurrent = ws.id === activeWorkspaceId;
              const canEdit = hasPermission(ws.role, PERMISSIONS.WORKSPACE_UPDATE);
              return (
                <Card
                  key={ws.id}
                  className={cn(
                    'flex flex-col justify-between transition-colors duration-150 hover:border-border-strong',
                    isCurrent && 'border-brand-mint/45',
                  )}
                >
                  <CardHeader>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-elevated text-xs font-semibold text-brand-mint">
                        {getInitials(ws.name)}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {isCurrent ? (
                          <span className="rounded border border-brand-mint/35 bg-brand-mint/12 px-1.5 py-0.5 text-[11px] font-medium text-brand-mint">
                            Active
                          </span>
                        ) : null}
                        <span
                          className={cn(
                            'rounded border px-1.5 py-0.5 text-[11px] font-medium',
                            getRoleBadgeClass(ws.role),
                          )}
                        >
                          {ROLE_LABELS[ws.role]}
                        </span>
                      </div>
                    </div>
                    <CardTitle className="mt-2 truncate">{ws.name}</CardTitle>
                    <CardDescription className="truncate font-mono text-xs">
                      {ws.slug}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 border-t border-border-subtle pt-3">
                    <div className="flex items-center justify-between text-xs text-fg-secondary">
                      <span>{pluralize(ws.projectCount, 'project')}</span>
                      <span>Created {formatDate(ws.createdAt)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <Button
                        type="button"
                        variant={isCurrent ? 'outline' : 'secondary'}
                        size="sm"
                        onClick={() => {
                          selectWorkspace(ws.id);
                          navigate(`/workspaces/${ws.id}`);
                        }}
                      >
                        {isCurrent ? 'Open' : 'Switch'}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      {canEdit ? (
                        <Link
                          to={`/workspaces/${ws.id}/settings`}
                          onClick={() => selectWorkspace(ws.id)}
                          aria-label={`Settings for ${ws.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle text-fg-secondary transition-colors hover:border-border-strong hover:text-fg"
                        >
                          <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {cursorStack.length > 1 || pagination?.hasMore ? (
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={cursorStack.length <= 1}
                onClick={() => setCursorStack((prev) => prev.slice(0, -1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!pagination?.hasMore || !pagination?.nextCursor}
                onClick={() => {
                  if (pagination?.nextCursor) {
                    setCursorStack((prev) => [...prev, pagination.nextCursor]);
                  }
                }}
              >
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}

      <CreateWorkspaceDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(ws) => {
          selectWorkspace(ws.id);
          navigate(`/workspaces/${ws.id}`);
        }}
      />
    </div>
  );
}
