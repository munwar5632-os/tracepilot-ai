import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '@/features/auth/hooks/useAuth';

/**
 * Restricts business routes to accounts with a verified email address.
 */
export function VerifiedEmailRoute() {
  const { status } = useAuth();

  if (status === 'verification-required') {
    return <Navigate to="/check-email" replace />;
  }

  return <Outlet />;
}
