import { Check, Circle } from 'lucide-react';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/features/auth/schemas/auth.schemas';
import { cn } from '@/lib/utils';

interface PasswordRequirementsProps {
  value: string;
}

export function PasswordRequirements({ value }: PasswordRequirementsProps) {
  const len = value.length;
  const meetsMin = len >= PASSWORD_MIN_LENGTH;
  const meetsMax = len <= PASSWORD_MAX_LENGTH;

  return (
    <ul className="mt-1.5 space-y-1 text-xs text-fg-secondary" aria-label="Password requirements">
      <li className={cn('flex items-center gap-1.5', meetsMin && 'text-status-healthy')}>
        {meetsMin ? (
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Circle className="h-3 w-3 shrink-0 text-fg-muted" aria-hidden="true" />
        )}
        <span>
          At least {PASSWORD_MIN_LENGTH} characters ({len}/{PASSWORD_MIN_LENGTH})
        </span>
      </li>
      <li className={cn('flex items-center gap-1.5', !meetsMax && 'text-status-critical')}>
        {meetsMax && len > 0 ? (
          <Check className="h-3.5 w-3.5 shrink-0 text-status-healthy" aria-hidden="true" />
        ) : (
          <Circle className="h-3 w-3 shrink-0 text-fg-muted" aria-hidden="true" />
        )}
        <span>Maximum {PASSWORD_MAX_LENGTH} characters (spaces and Unicode allowed)</span>
      </li>
    </ul>
  );
}
