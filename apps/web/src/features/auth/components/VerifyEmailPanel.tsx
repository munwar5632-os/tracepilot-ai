import { AlertCircle, CheckCircle2, MailCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Spinner } from '@/components/ui/spinner';
import { authApi } from '@/features/auth/api/auth.api';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { getFriendlyErrorMessage } from '@/lib/api/api-error';

function readFragmentToken(): string | null {
  const hash = window.location.hash;
  if (!hash || !hash.startsWith('#')) return null;
  const params = new URLSearchParams(hash.slice(1));
  const token = params.get('token');
  return token && token.trim().length > 0 ? token.trim() : null;
}

export function VerifyEmailPanel() {
  const [token] = useState<string | null>(() => readFragmentToken());
  const [state, setState] = useState<'idle' | 'pending' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isSignedIn = useAuthStore((s) => Boolean(s.accessToken));

  // Immediately clear the URL fragment so the token never lingers in browser history.
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  if (!token) {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-status-warning/35 bg-status-warning/10 p-4 text-[13px] text-fg"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
          <div>
            <p className="font-medium">Verification link missing</p>
            <p className="mt-1 text-fg-secondary">
              Please open the full verification link from your email, or request a new one below.
            </p>
          </div>
        </div>
        <Link
          to="/check-email"
          className={buttonVariants({ variant: 'outline', className: 'h-10 w-full' })}
        >
          Resend verification email
        </Link>
        <p className="text-center text-[13px] text-fg-secondary">
          <Link
            to="/login"
            className="font-medium text-brand-mint transition-opacity duration-150 hover:opacity-80"
          >
            Return to sign in
          </Link>
        </p>
      </div>
    );
  }

  const handleConfirm = async () => {
    setState('pending');
    setErrorMessage(null);
    try {
      await authApi.verifyEmail(token);
      if (useAuthStore.getState().accessToken) {
        try {
          const me = await authApi.getMe();
          useAuthStore.getState().setUser(me.data.user);
        } catch {
          // Verification succeeded even if profile refresh failed
        }
      }
      setState('success');
    } catch (err) {
      setErrorMessage(getFriendlyErrorMessage(err, 'The verification link is invalid or expired.'));
      setState('error');
    }
  };

  if (state === 'success') {
    return (
      <div className="space-y-4">
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-status-healthy/35 bg-status-healthy/10 p-4 text-sm text-fg"
        >
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-status-healthy"
            aria-hidden="true"
          />
          <div>
            <p className="font-medium">Email verified</p>
            <p className="mt-1 text-[13px] leading-relaxed text-fg-secondary">
              Your email address has been confirmed. You can now access your workspace.
            </p>
          </div>
        </div>
        <Link
          to={isSignedIn ? '/' : '/login'}
          className={buttonVariants({ variant: 'default', className: 'h-10 w-full font-semibold' })}
        >
          {isSignedIn ? 'Continue to console' : 'Sign in'}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {state === 'error' && errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-status-critical/35 bg-status-critical/10 px-3.5 py-2.5 text-[13px] text-fg"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <div className="rounded-lg border border-border-subtle bg-surface p-4 text-[13px] leading-relaxed text-fg-secondary">
        Click the button below to confirm your email address. Confirmation requires an explicit
        action so automated email scanners cannot consume your link.
      </div>

      <Button
        type="button"
        className="h-10 w-full text-sm font-semibold"
        disabled={state === 'pending'}
        onClick={() => {
          void handleConfirm();
        }}
      >
        {state === 'pending' ? (
          <>
            <Spinner className="text-brand-mint-fg" label="Verifying email" />
            Verifying…
          </>
        ) : (
          <>
            <MailCheck className="h-4 w-4" aria-hidden="true" />
            Confirm email address
          </>
        )}
      </Button>
      <p className="text-center text-[13px] text-fg-secondary">
        <Link
          to="/login"
          className="font-medium text-brand-mint transition-opacity duration-150 hover:opacity-80"
        >
          Return to sign in
        </Link>
      </p>
    </div>
  );
}
