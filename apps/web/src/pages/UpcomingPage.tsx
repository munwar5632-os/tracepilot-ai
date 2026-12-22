import { Clock, Home } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/feedback/EmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';

interface UpcomingPageProps {
  title: string;
  description: string;
}

export default function UpcomingPage({ title, description }: UpcomingPageProps) {
  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        description={description}
        badge={<Badge variant="neutral">Coming soon</Badge>}
      />
      <EmptyState
        icon={Clock}
        title={`${title} is not available yet`}
        description="This area will be enabled once its workspace features are rolled out."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Link to="/" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              <Home className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Overview
            </Link>
            <Link
              to="/system-status"
              className={buttonVariants({ variant: 'default', size: 'sm' })}
            >
              View System Status
            </Link>
          </div>
        }
      />
    </div>
  );
}
