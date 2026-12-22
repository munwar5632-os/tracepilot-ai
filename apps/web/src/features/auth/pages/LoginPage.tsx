import { CheckCircle2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { LoginForm } from '@/features/auth/components/LoginForm';

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  const resetSuccess = searchParams.get('reset') === 'success';

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-fg sm:text-[26px]">
          Welcome back
        </h1>
        <p className="text-sm text-fg-secondary">Sign in to access your monitoring workspace.</p>
      </div>

      {resetSuccess ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-md border border-status-healthy/35 bg-status-healthy/10 px-3.5 py-2.5 text-[13px] text-fg"
        >
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-status-healthy"
            aria-hidden="true"
          />
          <span>Your password has been reset. Please sign in with your new password.</span>
        </div>
      ) : null}

      <LoginForm />

      <p className="text-center text-[13px] text-fg-secondary">
        Don&apos;t have an account?{' '}
        <Link
          to="/register"
          className="font-medium text-brand-mint transition-opacity duration-150 hover:opacity-80"
        >
          Create account
        </Link>
      </p>
    </div>
  );
}
