import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { Spinner } from '@/components/ui/spinner';
import { useLogin } from '@/features/auth/hooks/useLogin';
import { loginFormSchema, type LoginFormValues } from '@/features/auth/schemas/auth.schemas';
import { getSafeRedirectPath } from '@/features/auth/utils/redirect';
import { getFriendlyErrorMessage } from '@/lib/api/api-error';

export function LoginForm() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const loginMutation = useLogin();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginFormValues) => {
    try {
      const response = await loginMutation.mutateAsync({
        email: values.email.trim(),
        password: values.password,
      });
      if (!response.data.user.emailVerified) {
        navigate('/check-email', { replace: true });
        return;
      }
      const next = getSafeRedirectPath(searchParams.get('next'), '/');
      navigate(next, { replace: true });
    } catch {
      // Handled inline via loginMutation.error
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
      {loginMutation.isError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-status-critical/35 bg-status-critical/10 px-3.5 py-2.5 text-[13px] text-fg"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
            aria-hidden="true"
          />
          <span>{getFriendlyErrorMessage(loginMutation.error, 'Invalid email or password.')}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="login-email">Email address</Label>
        <Input
          id="login-email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'login-email-error' : undefined}
          {...register('email')}
        />
        {errors.email ? (
          <p id="login-email-error" role="alert" className="text-xs text-status-critical">
            {errors.email.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="login-password">Password</Label>
          <Link
            to="/forgot-password"
            className="text-xs font-medium text-brand-mint transition-opacity duration-150 hover:opacity-80"
          >
            Forgot password?
          </Link>
        </div>
        <PasswordInput
          id="login-password"
          autoComplete="current-password"
          placeholder="Enter your password"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={errors.password ? 'login-password-error' : undefined}
          {...register('password')}
        />
        {errors.password ? (
          <p id="login-password-error" role="alert" className="text-xs text-status-critical">
            {errors.password.message}
          </p>
        ) : null}
      </div>

      <Button
        type="submit"
        className="h-10 w-full text-sm font-semibold"
        disabled={loginMutation.isPending}
      >
        {loginMutation.isPending ? (
          <>
            <Spinner className="text-brand-mint-fg" label="Signing in" />
            Signing in…
          </>
        ) : (
          'Sign in'
        )}
      </Button>
    </form>
  );
}
