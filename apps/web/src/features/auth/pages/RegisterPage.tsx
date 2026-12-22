import { Link } from 'react-router-dom';
import { RegisterForm } from '@/features/auth/components/RegisterForm';

export default function RegisterPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-fg sm:text-[26px]">
          Create your account
        </h1>
        <p className="text-sm text-fg-secondary">
          Start monitoring services from your own isolated workspace.
        </p>
      </div>

      <RegisterForm />

      <p className="text-center text-[13px] text-fg-secondary">
        Already have an account?{' '}
        <Link
          to="/login"
          className="font-medium text-brand-mint transition-opacity duration-150 hover:opacity-80"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
