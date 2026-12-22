import { Activity, PanelLeftClose, PanelLeftOpen, Sparkles } from 'lucide-react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { buildNavSections, type NavItemConfig } from '@/app/router/nav-config';
import { TracePilotIcon, TracePilotWordmark } from '@/assets/brand/TracePilotLogo';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useWorkspaceContext } from '@/features/workspaces/hooks/useWorkspaceContext';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui-store';

interface SidebarItemProps {
  item: NavItemConfig;
  collapsed: boolean;
  onNavigate?: () => void;
}

function isNavItemActive(item: NavItemConfig, pathname: string): boolean | undefined {
  if (item.id === 'monitoring') {
    return pathname === '/monitoring' || /\/environments\/[^/]+\/monitoring(\/|$)/.test(pathname);
  }
  if (item.id === 'services') {
    return pathname === '/services' || /\/environments\/[^/]+\/services(\/|$)/.test(pathname);
  }
  if (item.id === 'logs') {
    return pathname === '/logs' || /\/environments\/[^/]+\/logs(\/|$)/.test(pathname);
  }
  if (item.id === 'metrics') {
    return pathname === '/metrics' || /\/environments\/[^/]+\/metrics(\/|$)/.test(pathname);
  }
  if (item.id === 'investigations')
    return pathname === '/investigations' || /\/investigations(\/|$)/.test(pathname);
  if (item.id === 'incidents') {
    if (/\/investigations(\/|$)/.test(pathname)) return false;
    return pathname === '/incidents' || /\/environments\/[^/]+\/incidents(\/|$)/.test(pathname);
  }
  if (item.id === 'projects') {
    if (
      /\/environments\/[^/]+\/(monitoring|services|logs|metrics|incidents|investigations)(\/|$)/.test(
        pathname,
      )
    ) {
      return false;
    }
    return pathname === item.to || pathname.startsWith(`${item.to}/`);
  }
  return undefined;
}

function SidebarNavItem({ item, collapsed, onNavigate }: SidebarItemProps) {
  const Icon = item.icon;
  const { pathname } = useLocation();
  const customActive = isNavItemActive(item, pathname);
  const linkEl = (
    <NavLink
      to={item.to}
      end={item.to === '/' || item.to === '/workspaces'}
      onClick={onNavigate}
      aria-label={collapsed ? item.label : undefined}
      className={({ isActive }) => {
        const active = customActive !== undefined ? customActive : isActive;
        return cn(
          'group flex h-8 items-center rounded-md text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint',
          collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
          active
            ? 'bg-brand-mint/14 text-brand-mint'
            : 'text-fg-secondary hover:bg-elevated hover:text-fg',
        );
      }}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {!collapsed ? <span className="truncate">{item.label}</span> : null}
    </NavLink>
  );

  if (!collapsed) return linkEl;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{linkEl}</TooltipTrigger>
      <TooltipContent side="right">
        <span>{item.label}</span>
      </TooltipContent>
    </Tooltip>
  );
}

interface SidebarContentProps {
  collapsed: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
  showCollapseControl?: boolean;
}

export function SidebarContent({
  collapsed,
  onToggleCollapse,
  onNavigate,
  showCollapseControl = true,
}: SidebarContentProps) {
  const { activeWorkspaceId, can } = useWorkspaceContext();
  const sections = buildNavSections(activeWorkspaceId).map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.requiredPermission || can(item.requiredPermission)),
  }));

  return (
    <div className="flex h-full flex-col bg-surface text-fg">
      <div
        className={cn(
          'flex h-[60px] shrink-0 items-center border-b border-border-subtle',
          collapsed ? 'justify-center px-2' : 'justify-between px-4',
        )}
      >
        <Link
          to="/"
          onClick={onNavigate}
          aria-label="TracePilot AI Home"
          className="flex min-w-0 items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint"
        >
          {collapsed ? <TracePilotIcon className="h-7 w-7" /> : <TracePilotWordmark />}
        </Link>
      </div>

      <nav aria-label="Main navigation" className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
        {sections.map((section) =>
          section.items.length > 0 ? (
            <div key={section.id} className="space-y-1">
              {!collapsed ? (
                <div className="px-2.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                  {section.label}
                </div>
              ) : (
                <div className="mx-2 mb-1 h-px bg-border-subtle" aria-hidden="true" />
              )}
              <div className="space-y-0.5">
                {section.items.map((item) => (
                  <SidebarNavItem
                    key={item.id}
                    item={item}
                    collapsed={collapsed}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            </div>
          ) : null,
        )}
      </nav>

      <div className="shrink-0 space-y-0.5 border-t border-border-subtle p-2">
        <SidebarNavItem
          item={{
            id: 'system-status',
            label: 'System Status',
            to: '/system-status',
            icon: Activity,
            section: 'general',
            status: 'active',
            description: 'Live platform health and dependencies',
          }}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />

        {import.meta.env.DEV ? (
          <SidebarNavItem
            item={{
              id: 'dev-ui-preview',
              label: 'UI Preview',
              to: '/dev/ui-preview',
              icon: Sparkles,
              section: 'general',
              status: 'active',
              description: 'Component preview',
            }}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        ) : null}

        {showCollapseControl && onToggleCollapse ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            data-testid="sidebar-collapse-toggle"
            className={cn(
              'flex h-8 w-full cursor-pointer items-center rounded-md text-sm font-medium text-fg-secondary transition-colors duration-150 hover:bg-elevated hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint',
              collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
            )}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <>
                <PanelLeftClose className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Collapse</span>
              </>
            )}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function DesktopSidebar() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);

  return (
    <aside
      aria-label="Sidebar"
      data-collapsed={collapsed}
      className={cn(
        'hidden h-screen shrink-0 border-r border-border-subtle transition-[width] duration-200 ease-out lg:block',
        collapsed ? 'w-[68px]' : 'w-[240px]',
      )}
    >
      <SidebarContent collapsed={collapsed} onToggleCollapse={toggleSidebar} />
    </aside>
  );
}
