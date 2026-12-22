import { Link } from 'react-router-dom';
import { ResetPasswordForm } from '@/features/auth/components/ResetPasswordForm';

export default function ResetPasswordPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-fg sm:text-[26px]">
          Set a new password
        </h1>
        <p className="text-sm text-fg-secondary">
          Choose a strong passphrase. All existing sessions will be signed out after reset.
        </p>
      </div>

      <ResetPasswordForm />

      <p className="text-center text-[13px] text-fg-secondary">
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
