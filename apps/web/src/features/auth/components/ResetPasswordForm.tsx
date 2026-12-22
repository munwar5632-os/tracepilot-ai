import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { Spinner } from '@/components/ui/spinner';
import { authApi } from '@/features/auth/api/auth.api';
import {
  resetPasswordFormSchema,
  type ResetPasswordFormValues,
} from '@/features/auth/schemas/auth.schemas';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { getFriendlyErrorMessage } from '@/lib/api/api-error';
import { broadcastAuthEvent } from '@/lib/api/refresh-manager';
import { PasswordRequirements } from './PasswordRequirements';

function readFragmentToken(): string | null {
  const hash = window.location.hash;
  if (!hash || !hash.startsWith('#')) return null;
  const params = new URLSearchParams(hash.slice(1));
  const token = params.get('token');
  return token && token.trim().length > 0 ? token.trim() : null;
}

export function ResetPasswordForm() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [token] = useState<string | null>(() => readFragmentToken());
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  // Immediately remove the fragment token from browser history.
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });

  const passwordValue = watch('newPassword');

  if (!token) {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-status-warning/35 bg-status-warning/10 p-4 text-[13px] text-fg"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
          <div>
            <p className="font-medium">Reset link missing or incomplete</p>
            <p className="mt-1 text-fg-secondary">
              Please open the full password reset link from your email, or request a new one.
            </p>
          </div>
        </div>
        <Link
          to="/forgot-password"
          className={buttonVariants({ variant: 'outline', className: 'h-10 w-full' })}
        >
          Request a new reset link
        </Link>
      </div>
    );
  }

  const onSubmit = async (values: ResetPasswordFormValues) => {
    setApiError(null);
    setSubmitting(true);
    try {
      await authApi.resetPassword({
        token,
        newPassword: values.newPassword,
      });
      useAuthStore.getState().clearSession('unauthenticated');
      queryClient.clear();
      broadcastAuthEvent('logout');
      navigate('/login?reset=success', { replace: true });
    } catch (err) {
      setApiError(getFriendlyErrorMessage(err, 'The reset link is invalid or expired.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        void handleSubmit(onSubmit)(e);
      }}
      noValidate
      className="space-y-4"
    >
      {apiError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-status-critical/35 bg-status-critical/10 px-3.5 py-2.5 text-[13px] text-fg"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
            aria-hidden="true"
          />
          <span>{apiError}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="reset-password">New password</Label>
        <PasswordInput
          id="reset-password"
          autoComplete="new-password"
          placeholder="Create a new strong passphrase"
          aria-invalid={Boolean(errors.newPassword)}
          aria-describedby={errors.newPassword ? 'reset-password-error' : undefined}
          {...register('newPassword')}
        />
        <PasswordRequirements value={passwordValue ?? ''} />
        {errors.newPassword ? (
          <p id="reset-password-error" role="alert" className="text-xs text-status-critical">
            {errors.newPassword.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="reset-confirm-password">Confirm new password</Label>
        <PasswordInput
          id="reset-confirm-password"
          autoComplete="new-password"
          placeholder="Re-enter your new passphrase"
          aria-invalid={Boolean(errors.confirmPassword)}
          aria-describedby={errors.confirmPassword ? 'reset-confirm-error' : undefined}
          {...register('confirmPassword')}
        />
        {errors.confirmPassword ? (
          <p id="reset-confirm-error" role="alert" className="text-xs text-status-critical">
            {errors.confirmPassword.message}
          </p>
        ) : null}
      </div>

      <Button type="submit" className="h-10 w-full text-sm font-semibold" disabled={submitting}>
        {submitting ? (
          <>
            <Spinner className="text-brand-mint-fg" label="Updating password" />
            Resetting password…
          </>
        ) : (
          'Reset password'
        )}
      </Button>
    </form>
  );
}
