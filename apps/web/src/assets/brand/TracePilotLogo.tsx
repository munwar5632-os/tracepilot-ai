import { cn } from '@/lib/utils';

interface BrandProps {
  className?: string;
}

/**
 * Compact geometric TracePilot telemetry pulse emblem.
 * Transparent background; legible down to 16px in both dark and light themes.
 */
export function TracePilotIcon({ className }: BrandProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn('h-7 w-7 shrink-0', className)}
    >
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="8"
        className="fill-brand-mint/12 stroke-brand-mint/45"
        strokeWidth="1.5"
      />
      <path
        d="M6.5 16.5h4.2l2.1-5.2 3.1 9.4 2.6-6.9 1.8 2.7h5.2"
        className="stroke-brand-mint"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface WordmarkProps extends BrandProps {
  showTagline?: boolean;
}

export function TracePilotWordmark({ className, showTagline = false }: WordmarkProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <TracePilotIcon className="h-7 w-7" />
      <span className="flex flex-col leading-none">
        <span className="inline-flex items-baseline gap-1 text-[15px] font-semibold tracking-tight text-fg">
          TracePilot
          <span className="text-[11px] font-semibold tracking-wide text-ai-purple">AI</span>
        </span>
        {showTagline ? (
          <span className="mt-0.5 text-[10px] font-medium tracking-wide text-fg-muted">
            Observability Console
          </span>
        ) : null}
      </span>
    </span>
  );
}
