import { Check, ChevronsUpDown, FolderKanban, Plus, Search } from 'lucide-react';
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
import { CreateProjectDialog } from '@/features/projects/components/CreateProjectDialog';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { PERMISSIONS } from '@/lib/permissions/permissions';

export function ProjectSwitcher() {
  const navigate = useNavigate();
  const { activeWorkspaceId, projects, projectsQuery, activeProject, selectProject, can } =
    useWorkspaceContext();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) => p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q),
    );
  }, [projects, search]);

  if (!activeWorkspaceId) return null;

  const canCreate = can(PERMISSIONS.PROJECT_CREATE);
  const label = activeProject?.name ?? (projectsQuery.isLoading ? 'Loading…' : 'Select project');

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
            data-testid="project-switcher-trigger"
            aria-label={`Project: ${label}`}
            className="inline-flex h-8 max-w-[180px] cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-2.5 text-[13px] text-fg-secondary transition-colors duration-150 hover:border-border-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint"
          >
            <FolderKanban className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
            <span className="truncate">{label}</span>
            <ChevronsUpDown className="h-3 w-3 shrink-0 text-fg-muted" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64 p-1.5">
          <DropdownMenuLabel>Projects</DropdownMenuLabel>

          {projects.length > 3 ? (
            <div className="px-1.5 pb-1.5">
              <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-canvas px-2 py-1.5">
                <Search className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="Filter projects…"
                  aria-label="Filter projects"
                  className="w-full bg-transparent text-xs text-fg placeholder:text-fg-muted focus:outline-none"
                />
              </div>
            </div>
          ) : null}

          <div className="max-h-60 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-2.5 py-3 text-center text-xs text-fg-secondary">
                {projects.length === 0 ? 'No projects yet.' : 'No projects match your search.'}
              </div>
            ) : (
              filtered.map((project) => {
                const isSelected = project.id === activeProject?.id;
                return (
                  <DropdownMenuItem
                    key={project.id}
                    onSelect={() => {
                      selectProject(project.id);
                      navigate(`/workspaces/${activeWorkspaceId}/projects/${project.id}`);
                    }}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-fg">{project.name}</div>
                      <div className="truncate font-mono text-[11px] text-fg-muted">
                        {project.slug}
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

          <DropdownMenuItem onSelect={() => navigate(`/workspaces/${activeWorkspaceId}/projects`)}>
            <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
            All projects
          </DropdownMenuItem>

          {canCreate ? (
            <DropdownMenuItem
              onSelect={() => {
                setOpen(false);
                setCreateOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5 text-brand-mint" aria-hidden="true" />
              Create project
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <CreateProjectDialog
        workspaceId={activeWorkspaceId}
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(project) => {
          selectProject(project.id);
          navigate(`/workspaces/${activeWorkspaceId}/projects/${project.id}`);
        }}
      />
    </>
  );
}
