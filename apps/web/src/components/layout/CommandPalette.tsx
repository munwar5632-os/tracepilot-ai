import { Moon, PanelLeft, Search, Sparkles, Sun } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { buildNavSections, SYSTEM_STATUS_NAV } from '@/app/router/nav-config';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui-store';

interface CommandAction {
  id: string;
  label: string;
  description: string;
  group: 'Navigation' | 'Actions';
  badge?: string;
  icon: typeof Search;
  onSelect: () => void;
}

export function CommandPalette() {
  const navigate = useNavigate();
  const open = useUiStore((s) => s.commandPaletteOpen);
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const { activeWorkspaceId, can } = useWorkspaceContext();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Register global Ctrl+K / Cmd+K shortcut.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(!useUiStore.getState().commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setOpen]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const actions = useMemo<CommandAction[]>(() => {
    const allowedNav = [
      SYSTEM_STATUS_NAV,
      ...buildNavSections(activeWorkspaceId)
        .flatMap((section) => section.items)
        .filter((item) => !item.requiredPermission || can(item.requiredPermission)),
    ];
    const navItems: CommandAction[] = allowedNav.map((item) => ({
      id: `nav-${item.id}`,
      label: item.label,
      description: item.description,
      group: 'Navigation',
      icon: item.icon,
      onSelect: () => {
        navigate(item.to);
        setOpen(false);
      },
    }));

    if (import.meta.env.DEV) {
      navItems.push({
        id: 'nav-dev-preview',
        label: 'UI Component Preview',
        description: 'Development-only shell and component fixture showcase',
        group: 'Navigation',
        badge: 'DEV',
        icon: Sparkles,
        onSelect: () => {
          navigate('/dev/ui-preview');
          setOpen(false);
        },
      });
    }

    const utilityActions: CommandAction[] = [
      {
        id: 'action-theme',
        label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        description: 'Toggle application color scheme',
        group: 'Actions',
        icon: theme === 'dark' ? Sun : Moon,
        onSelect: () => {
          toggleTheme();
          setOpen(false);
        },
      },
      {
        id: 'action-sidebar',
        label: 'Toggle sidebar collapse',
        description: 'Expand or collapse desktop navigation rail',
        group: 'Actions',
        icon: PanelLeft,
        onSelect: () => {
          toggleSidebar();
          setOpen(false);
        },
      },
    ];

    return [...navItems, ...utilityActions];
  }, [activeWorkspaceId, can, navigate, setOpen, theme, toggleSidebar, toggleTheme]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return actions;
    return actions.filter(
      (item) =>
        item.label.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle),
    );
  }, [actions, query]);

  const safeIndex = filtered.length === 0 ? 0 : Math.min(activeIndex, filtered.length - 1);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        hideCloseButton
        className="top-[18%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <DialogTitle className="sr-only">Command Palette</DialogTitle>
        <DialogDescription className="sr-only">
          Search pages and console actions. Press Escape to close.
        </DialogDescription>

        <div className="flex items-center gap-2.5 border-b border-border-subtle px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={filtered[safeIndex]?.id}
            placeholder="Jump to page or run action…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex((prev) =>
                  filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0,
                );
              } else if (event.key === 'Enter' && filtered[safeIndex]) {
                event.preventDefault();
                filtered[safeIndex].onSelect();
              }
            }}
            className="w-full bg-transparent text-sm text-fg placeholder:text-fg-muted focus:outline-none focus-visible:outline-none"
          />
          <kbd className="rounded border border-border-subtle bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
            ESC
          </kbd>
        </div>

        <ul id="command-palette-list" role="listbox" className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <li className="px-3 py-8 text-center text-xs text-fg-secondary">
              No matching pages or actions found.
            </li>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === safeIndex;
              return (
                <li
                  key={item.id}
                  id={item.id}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-xs transition-colors duration-100',
                    isSelected ? 'bg-hover text-fg' : 'text-fg-secondary hover:bg-elevated',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="truncate font-medium text-fg">{item.label}</div>
                      <div className="truncate text-[11px] text-fg-muted">{item.description}</div>
                    </div>
                  </div>
                  {item.badge ? (
                    <Badge
                      variant={item.badge === 'DEV' ? 'ai' : 'neutral'}
                      className="shrink-0 text-[10px]"
                    >
                      {item.badge}
                    </Badge>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
