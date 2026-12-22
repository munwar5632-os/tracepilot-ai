import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { Spinner } from '@/components/ui/spinner';
import { useRegister } from '@/features/auth/hooks/useRegister';
import { registerFormSchema, type RegisterFormValues } from '@/features/auth/schemas/auth.schemas';
import { getFriendlyErrorMessage } from '@/lib/api/api-error';
import { PasswordRequirements } from './PasswordRequirements';

export function RegisterForm() {
  const navigate = useNavigate();
  const registerMutation = useRegister();

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { fullName: '', email: '', password: '', confirmPassword: '' },
  });

  const passwordValue = watch('password');

  const onSubmit = async (values: RegisterFormValues) => {
    try {
      // Never send confirmPassword and never trim the password.
      await registerMutation.mutateAsync({
        fullName: values.fullName.trim(),
        email: values.email.trim(),
        password: values.password,
      });
      navigate('/check-email', { replace: true });
    } catch {
      // Handled inline via registerMutation.error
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
      {registerMutation.isError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-status-critical/35 bg-status-critical/10 px-3.5 py-2.5 text-[13px] text-fg"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-status-critical"
            aria-hidden="true"
          />
          <span>
            {getFriendlyErrorMessage(
              registerMutation.error,
              'Could not submit your registration. Please try again.',
            )}
          </span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="register-full-name">Full name</Label>
        <Input
          id="register-full-name"
          type="text"
          autoComplete="name"
          placeholder="Jordan Patel"
          aria-invalid={Boolean(errors.fullName)}
          aria-describedby={errors.fullName ? 'register-name-error' : undefined}
          {...register('fullName')}
        />
        {errors.fullName ? (
          <p id="register-name-error" role="alert" className="text-xs text-status-critical">
            {errors.fullName.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="register-email">Email address</Label>
        <Input
          id="register-email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'register-email-error' : undefined}
          {...register('email')}
        />
        {errors.email ? (
          <p id="register-email-error" role="alert" className="text-xs text-status-critical">
            {errors.email.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="register-password">Password</Label>
        <PasswordInput
          id="register-password"
          autoComplete="new-password"
          placeholder="Create a strong passphrase"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={errors.password ? 'register-password-error' : undefined}
          {...register('password')}
        />
        <PasswordRequirements value={passwordValue ?? ''} />
        {errors.password ? (
          <p id="register-password-error" role="alert" className="text-xs text-status-critical">
            {errors.password.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="register-confirm-password">Confirm password</Label>
        <PasswordInput
          id="register-confirm-password"
          autoComplete="new-password"
          placeholder="Re-enter your passphrase"
          aria-invalid={Boolean(errors.confirmPassword)}
          aria-describedby={errors.confirmPassword ? 'register-confirm-error' : undefined}
          {...register('confirmPassword')}
        />
        {errors.confirmPassword ? (
          <p id="register-confirm-error" role="alert" className="text-xs text-status-critical">
            {errors.confirmPassword.message}
          </p>
        ) : null}
      </div>

      <Button
        type="submit"
        className="h-10 w-full text-sm font-semibold"
        disabled={registerMutation.isPending}
      >
        {registerMutation.isPending ? (
          <>
            <Spinner className="text-brand-mint-fg" label="Creating account" />
            Creating account…
          </>
        ) : (
          'Create account'
        )}
      </Button>
    </form>
  );
}
