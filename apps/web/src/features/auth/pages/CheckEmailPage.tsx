import { AlertCircle, CheckCircle2, Mail } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { authApi } from '@/features/auth/api/auth.api';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { ApiError, getFriendlyErrorMessage } from '@/lib/api/api-error';

export default function CheckEmailPage() {
  const { pendingEmail, user, logout } = useAuth();
  const [email, setEmail] = useState(pendingEmail || user?.email || '');
  const [editingEmail, setEditingEmail] = useState(!(pendingEmail || user?.email));
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleResend = async () => {
    const trimmed = email.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', message: 'Please enter your email address.' });
      setEditingEmail(true);
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await authApi.resendVerification(trimmed);
      useAuthStore.getState().setPendingEmail(trimmed.toLowerCase());
      setCooldown(60);
      setFeedback({
        type: 'success',
        message: 'If the account is eligible, a verification email has been sent.',
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429 && err.retryAfterSeconds) {
        setCooldown(err.retryAfterSeconds);
      }
      setFeedback({
        type: 'error',
        message: getFriendlyErrorMessage(err, 'Unable to resend verification email.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-brand-mint/30 bg-brand-mint/12 text-brand-mint">
          <Mail className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-fg sm:text-[26px]">
            Check your email
          </h1>
          <p className="text-sm leading-relaxed text-fg-secondary">
            If your account is eligible, we&apos;ve sent a verification link to confirm your email
            address before accessing your workspace.
          </p>
        </div>
      </div>

      {feedback ? (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={
            feedback.type === 'error'
              ? 'flex items-start gap-2.5 rounded-md border border-status-critical/35 bg-status-critical/10 px-3.5 py-2.5 text-[13px] text-fg'
              : 'flex items-start gap-2.5 rounded-md border border-status-healthy/35 bg-status-healthy/10 px-3.5 py-2.5 text-[13px] text-fg'
          }
        >
          {feedback.type === 'error' ? (
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-status-healthy"
              aria-hidden="true"
            />
          )}
          <span>{feedback.message}</span>
        </div>
      ) : null}

      <div className="space-y-4 rounded-lg border border-border-subtle bg-surface p-4">
        {editingEmail ? (
          <div className="space-y-1.5">
            <Label htmlFor="resend-email">Email address</Label>
            <Input
              id="resend-email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="truncate font-medium text-fg">{email}</span>
            <button
              type="button"
              onClick={() => setEditingEmail(true)}
              className="shrink-0 cursor-pointer text-xs font-medium text-brand-mint hover:opacity-80"
            >
              Change email
            </button>
          </div>
        )}

        <Button
          type="button"
          variant="outline"
          className="h-10 w-full"
          disabled={submitting || cooldown > 0}
          onClick={() => {
            void handleResend();
          }}
        >
          {submitting ? (
            <>
              <Spinner label="Sending verification email" />
              Sending…
            </>
          ) : cooldown > 0 ? (
            `Resend available in ${cooldown}s`
          ) : (
            'Resend verification email'
          )}
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-fg-secondary">
        <Link
          to="/login"
          className="font-medium text-brand-mint transition-opacity duration-150 hover:opacity-80"
        >
          Back to sign in
        </Link>
        {user ? (
          <button
            type="button"
            onClick={() => {
              void logout();
            }}
            className="cursor-pointer font-medium text-fg-secondary hover:text-fg"
          >
            Sign out
          </button>
        ) : null}
      </div>
    </div>
  );
}
