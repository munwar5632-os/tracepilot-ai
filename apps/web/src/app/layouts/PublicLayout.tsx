import { Link, Outlet } from 'react-router-dom';
import { TracePilotWordmark } from '@/assets/brand/TracePilotLogo';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { ThemeToggle } from '@/components/layout/ThemeToggle';

export function PublicLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-fg">
      <header className="flex h-[60px] items-center justify-between border-b border-border-subtle bg-surface px-4 sm:px-6">
        <Link
          to="/"
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint"
        >
          <TracePilotWordmark />
        </Link>
        <ThemeToggle />
      </header>
      <main className="flex-1 px-4 py-10 sm:px-6">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}
