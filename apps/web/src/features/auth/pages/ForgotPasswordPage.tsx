import { Link } from 'react-router-dom';
import { ForgotPasswordForm } from '@/features/auth/components/ForgotPasswordForm';

export default function ForgotPasswordPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-fg sm:text-[26px]">
          Reset your password
        </h1>
        <p className="text-sm text-fg-secondary">
          Enter your email address and we&apos;ll send instructions if an eligible account exists.
        </p>
      </div>

      <ForgotPasswordForm />

      <p className="text-center text-[13px] text-fg-secondary">
        Remembered your password?{' '}
        <Link
          to="/login"
          className="font-medium text-brand-mint transition-opacity duration-150 hover:opacity-80"
        >
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
