import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { useAuth } from '@/features/auth/hooks/useAuth';

/**
 * Guards authenticated routes (allows both verified and unverified accounts unless wrapped
 * in VerifiedEmailRoute). Distinguishes temporary outages from invalid sessions.
 */
export function ProtectedRoute() {
  const { status, errorMessage, retrySessionRestore } = useAuth();
  const location = useLocation();

  if (status === 'initializing') {
    return (
      <div className="mx-auto max-w-md py-16">
        <LoadingState label="Restoring session…" rows={2} />
      </div>
    );
  }

  if (status === 'temporarily-unavailable') {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <ErrorState
          title="Connection unavailable"
          description={
            errorMessage ||
            'Unable to verify your session right now. Please ensure the backend service is reachable and retry.'
          }
          retryLabel="Retry"
          onRetry={() => {
            void retrySessionRestore();
          }}
        />
      </div>
    );
  }

  if (status === 'unauthenticated') {
    const returnTo = `${location.pathname}${location.search}`;
    const target =
      returnTo && returnTo !== '/' ? `/login?next=${encodeURIComponent(returnTo)}` : '/login';
    return <Navigate to={target} replace />;
  }

  return <Outlet />;
}
