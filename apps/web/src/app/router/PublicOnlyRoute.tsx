import { Navigate, Outlet, useSearchParams } from 'react-router-dom';
import { LoadingState } from '@/components/feedback/LoadingState';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { getSafeRedirectPath } from '@/features/auth/utils/redirect';

/**
 * Redirects already-signed-in users away from /login and /register.
 */
export function PublicOnlyRoute() {
  const { status } = useAuth();
  const [searchParams] = useSearchParams();

  if (status === 'initializing') {
    return (
      <div className="mx-auto max-w-md py-10">
        <LoadingState label="Checking session…" rows={2} />
      </div>
    );
  }

  if (status === 'verification-required') {
    return <Navigate to="/check-email" replace />;
  }

  if (status === 'authenticated') {
    const next = getSafeRedirectPath(searchParams.get('next'), '/');
    return <Navigate to={next} replace />;
  }

  return <Outlet />;
}
