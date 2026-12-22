import { Outlet, useLocation } from 'react-router-dom';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { MobileNavDrawer } from '@/components/layout/MobileNavDrawer';
import { DesktopSidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import type { BreadcrumbItem } from '@/components/ui/breadcrumb';

const ROUTE_LABELS: Record<string, string> = {
  '/': 'Overview',
  '/system-status': 'System Status',
  '/workspaces': 'Workspaces',
  '/services': 'Services',
  '/incidents': 'Incidents',
  '/logs': 'Live Logs',
  '/metrics': 'Metrics',
  '/assistant': 'AI Assistant',
  '/knowledge-base': 'Knowledge Base',
  '/settings': 'Security',
  '/settings/security': 'Security',
  ...(import.meta.env.DEV ? { '/dev/ui-preview': 'UI Preview' } : {}),
};

function buildBreadcrumbs(pathname: string): BreadcrumbItem[] {
  const exact = ROUTE_LABELS[pathname];
  if (exact) {
    return pathname === '/'
      ? [{ label: 'TracePilot AI' }, { label: 'Overview' }]
      : [{ label: 'TracePilot AI', to: '/' }, { label: exact }];
  }

  if (pathname.includes('/settings')) {
    return [
      { label: 'TracePilot AI', to: '/' },
      { label: 'Workspaces', to: '/workspaces' },
      { label: 'Settings' },
    ];
  }
  if (pathname.includes('/audit-logs')) {
    return [
      { label: 'TracePilot AI', to: '/' },
      { label: 'Workspaces', to: '/workspaces' },
      { label: 'Audit Logs' },
    ];
  }
  if (pathname.includes('/members')) {
    return [
      { label: 'TracePilot AI', to: '/' },
      { label: 'Workspaces', to: '/workspaces' },
      { label: 'Members' },
    ];
  }
  if (pathname.includes('/projects/')) {
    return [
      { label: 'TracePilot AI', to: '/' },
      { label: 'Workspaces', to: '/workspaces' },
      { label: 'Project Detail' },
    ];
  }
  if (pathname.includes('/projects')) {
    return [
      { label: 'TracePilot AI', to: '/' },
      { label: 'Workspaces', to: '/workspaces' },
      { label: 'Projects' },
    ];
  }
  if (pathname.startsWith('/workspaces/')) {
    return [
      { label: 'TracePilot AI', to: '/' },
      { label: 'Workspaces', to: '/workspaces' },
      { label: 'Workspace' },
    ];
  }
  return [{ label: 'TracePilot AI', to: '/' }, { label: 'Page' }];
}

export function AppLayout() {
  const { pathname } = useLocation();
  const breadcrumbs = buildBreadcrumbs(pathname);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-canvas text-fg">
      <DesktopSidebar />
      <MobileNavDrawer />
      <CommandPalette />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar breadcrumbs={breadcrumbs} />
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
}
