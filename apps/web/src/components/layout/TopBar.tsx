import { Menu, Search } from 'lucide-react';
import { Breadcrumb, type BreadcrumbItem } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useUiStore } from '@/stores/ui-store';
import { AccountMenu } from './AccountMenu';
import { EnvironmentSwitcher } from './EnvironmentSwitcher';
import { NotificationMenu } from './NotificationMenu';
import { ProjectSwitcher } from './ProjectSwitcher';
import { ThemeToggle } from './ThemeToggle';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';

interface TopBarProps {
  breadcrumbs: BreadcrumbItem[];
}

export function TopBar({ breadcrumbs }: TopBarProps) {
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const { isVerified } = useAuth();

  return (
    <header className="sticky top-0 z-30 flex h-[60px] shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface/95 px-3 backdrop-blur sm:px-5">
      <div className="flex min-w-0 items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Open navigation menu"
          onClick={() => setMobileNavOpen(true)}
          className="lg:hidden"
          data-testid="mobile-nav-trigger"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </Button>

        {isVerified ? (
          <div className="flex min-w-0 items-center gap-1.5">
            <WorkspaceSwitcher />
            <div className="hidden items-center gap-1.5 md:flex">
              <ProjectSwitcher />
            </div>
            <div className="hidden items-center gap-1.5 xl:flex">
              <EnvironmentSwitcher />
            </div>
            <span
              className="mx-1.5 hidden h-4 w-px bg-border-subtle 2xl:block"
              aria-hidden="true"
            />
            <Breadcrumb items={breadcrumbs} className="hidden 2xl:block" />
          </div>
        ) : (
          <Breadcrumb items={breadcrumbs} className="hidden sm:block" />
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Open command palette"
          data-testid="command-palette-trigger"
          className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-border-subtle bg-canvas px-2.5 text-xs text-fg-muted transition-colors duration-150 hover:border-border-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint"
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Search…</span>
          <kbd className="hidden rounded border border-border-subtle bg-elevated px-1 py-0.5 font-mono text-[10px] text-fg-muted md:inline">
            Ctrl K
          </kbd>
        </button>

        <ThemeToggle />
        <NotificationMenu />
        <AccountMenu />
      </div>
    </header>
  );
}
