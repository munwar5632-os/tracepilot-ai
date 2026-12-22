import { Compass, Home } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { buttonVariants } from '@/components/ui/button-variants';

export default function NotFoundPage() {
  return (
    <div className="mx-auto max-w-xl py-12">
      <EmptyState
        icon={Compass}
        title="Page not found (404)"
        description="The requested route does not exist in TracePilot AI. Use the sidebar, command palette (Ctrl+K), or return home."
        action={
          <Link to="/" className={buttonVariants({ size: 'sm' })}>
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            Return to Overview
          </Link>
        }
      />
    </div>
  );
}
