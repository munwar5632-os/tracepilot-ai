import { Check, ChevronsUpDown, Globe } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { ENVIRONMENT_TYPE_LABELS, getEnvironmentDotClass } from '@/lib/utils/format';
import { cn } from '@/lib/utils';

export function EnvironmentSwitcher() {
  const { activeProjectId, environments, environmentsQuery, activeEnvironment, selectEnvironment } =
    useWorkspaceContext();

  if (!activeProjectId) return null;

  const label =
    activeEnvironment?.name ?? (environmentsQuery.isLoading ? 'Loading…' : 'Environment');

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="environment-switcher-trigger"
          aria-label={`Environment: ${label}`}
          className="inline-flex h-8 max-w-[160px] cursor-pointer items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-2.5 text-[13px] text-fg-secondary transition-colors duration-150 hover:border-border-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint"
        >
          {activeEnvironment ? (
            <span
              className={cn(
                'h-2 w-2 shrink-0 rounded-full',
                getEnvironmentDotClass(activeEnvironment.type),
              )}
              aria-hidden="true"
            />
          ) : (
            <Globe className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
          )}
          <span className="truncate">{label}</span>
          <ChevronsUpDown className="h-3 w-3 shrink-0 text-fg-muted" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56 p-1.5">
        <DropdownMenuLabel>Environments</DropdownMenuLabel>
        {environments.length === 0 ? (
          <div className="px-2.5 py-3 text-center text-xs text-fg-secondary">
            No environments available.
          </div>
        ) : (
          environments.map((env) => {
            const isSelected = env.id === activeEnvironment?.id;
            return (
              <DropdownMenuItem
                key={env.id}
                onSelect={() => selectEnvironment(env.id)}
                className="flex items-center justify-between gap-2 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      'h-2 w-2 shrink-0 rounded-full',
                      getEnvironmentDotClass(env.type),
                    )}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-fg">{env.name}</div>
                    <div className="truncate text-[11px] text-fg-muted">
                      {ENVIRONMENT_TYPE_LABELS[env.type]}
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
