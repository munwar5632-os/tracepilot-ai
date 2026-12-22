import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { authApi } from '@/features/auth/api/auth.api';
import {
  forgotPasswordFormSchema,
  type ForgotPasswordFormValues,
} from '@/features/auth/schemas/auth.schemas';
import { getFriendlyErrorMessage } from '@/lib/api/api-error';

export function ForgotPasswordForm() {
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordFormSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordFormValues) => {
    setApiError(null);
    setSubmitting(true);
    try {
      await authApi.forgotPassword(values.email.trim());
      setSubmitted(true);
    } catch (err) {
      setApiError(getFriendlyErrorMessage(err, 'Unable to request password reset right now.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div
        role="status"
        className="flex items-start gap-3 rounded-lg border border-status-healthy/35 bg-status-healthy/10 p-4 text-sm text-fg"
      >
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-status-healthy" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-medium">Check your inbox</p>
          <p className="text-[13px] leading-relaxed text-fg-secondary">
            If an eligible account matches that email address, password reset instructions have been
            sent.
          </p>
        </div>
      </div>
    );
  }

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
        <Label htmlFor="forgot-email">Email address</Label>
        <Input
          id="forgot-email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'forgot-email-error' : undefined}
          {...register('email')}
        />
        {errors.email ? (
          <p id="forgot-email-error" role="alert" className="text-xs text-status-critical">
            {errors.email.message}
          </p>
        ) : null}
      </div>

      <Button type="submit" className="h-10 w-full text-sm font-semibold" disabled={submitting}>
        {submitting ? (
          <>
            <Spinner className="text-brand-mint-fg" label="Sending reset instructions" />
            Sending instructions…
          </>
        ) : (
          'Send reset instructions'
        )}
      </Button>
    </form>
  );
}
