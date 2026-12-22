import { Check, ChevronsUpDown, Layers, Plus, Search, Settings } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CreateWorkspaceDialog } from '@/features/workspaces/components/CreateWorkspaceDialog';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { getRoleBadgeClass, PERMISSIONS, ROLE_LABELS } from '@/lib/permissions/permissions';
import { getInitials } from '@/lib/utils/format';
import { cn } from '@/lib/utils';

export function WorkspaceSwitcher() {
  const navigate = useNavigate();
  const { workspaces, workspacesQuery, activeWorkspace, selectWorkspace, can } =
    useWorkspaceContext();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter(
      (ws) => ws.name.toLowerCase().includes(q) || ws.slug.toLowerCase().includes(q),
    );
  }, [workspaces, search]);

  const label =
    activeWorkspace?.name ?? (workspacesQuery.isLoading ? 'Loading…' : 'Create workspace');

  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch('');
        }}
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-testid="workspace-switcher-trigger"
            aria-label={`Workspace: ${label}`}
            className="inline-flex h-8 max-w-[200px] cursor-pointer items-center gap-2 rounded-md border border-border-subtle bg-surface px-2.5 text-[13px] font-medium text-fg transition-colors duration-150 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint"
          >
            {activeWorkspace ? (
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-brand-mint/15 text-[10px] font-semibold text-brand-mint">
                {getInitials(activeWorkspace.name)}
              </span>
            ) : (
              <Layers className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
            )}
            <span className="truncate">{label}</span>
            <ChevronsUpDown className="h-3 w-3 shrink-0 text-fg-muted" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72 p-1.5">
          <DropdownMenuLabel className="flex items-center justify-between">
            <span>Workspaces</span>
            {activeWorkspace ? (
              <span
                className={cn(
                  'rounded border px-1.5 py-0.5 text-[10px] font-medium normal-case tracking-normal',
                  getRoleBadgeClass(activeWorkspace.role),
                )}
              >
                {ROLE_LABELS[activeWorkspace.role]}
              </span>
            ) : null}
          </DropdownMenuLabel>

          {workspaces.length > 3 ? (
            <div className="px-1.5 pb-1.5">
              <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-canvas px-2 py-1.5">
                <Search className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="Filter workspaces…"
                  aria-label="Filter workspaces"
                  className="w-full bg-transparent text-xs text-fg placeholder:text-fg-muted focus:outline-none"
                />
              </div>
            </div>
          ) : null}

          <div className="max-h-60 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-2.5 py-3 text-center text-xs text-fg-secondary">
                {workspaces.length === 0
                  ? 'No accessible workspaces yet.'
                  : 'No workspaces match your search.'}
              </div>
            ) : (
              filtered.map((ws) => {
                const isSelected = ws.id === activeWorkspace?.id;
                return (
                  <DropdownMenuItem
                    key={ws.id}
                    onSelect={() => {
                      selectWorkspace(ws.id);
                      navigate(`/workspaces/${ws.id}`);
                    }}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border-subtle bg-elevated text-[10px] font-semibold text-brand-mint">
                        {getInitials(ws.name)}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-fg">{ws.name}</div>
                        <div className="truncate text-[11px] text-fg-muted">
                          {ROLE_LABELS[ws.role]}
                        </div>
                      </div>
                    </div>
                    {isSelected ? (
                      <Check className="h-4 w-4 shrink-0 text-brand-mint" aria-hidden="true" />
                    ) : null}
                  </DropdownMenuItem>
                );
              })
            )}
          </div>

          <DropdownMenuSeparator />

          {activeWorkspace && can(PERMISSIONS.WORKSPACE_UPDATE) ? (
            <DropdownMenuItem
              onSelect={() => navigate(`/workspaces/${activeWorkspace.id}/settings`)}
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              Workspace settings
            </DropdownMenuItem>
          ) : null}

          <DropdownMenuItem onSelect={() => navigate('/workspaces')}>
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            All workspaces
          </DropdownMenuItem>

          <DropdownMenuItem
            onSelect={() => {
              setOpen(false);
              setCreateOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5 text-brand-mint" aria-hidden="true" />
            Create workspace
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <CreateWorkspaceDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(ws) => {
          selectWorkspace(ws.id);
          navigate(`/workspaces/${ws.id}`);
        }}
      />
    </>
  );
}
