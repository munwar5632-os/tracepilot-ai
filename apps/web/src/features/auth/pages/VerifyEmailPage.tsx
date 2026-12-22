import { VerifyEmailPanel } from '@/features/auth/components/VerifyEmailPanel';

export default function VerifyEmailPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-fg sm:text-[26px]">
          Verify your email
        </h1>
        <p className="text-sm text-fg-secondary">Complete verification to unlock your workspace.</p>
      </div>

      <VerifyEmailPanel />
    </div>
  );
}
