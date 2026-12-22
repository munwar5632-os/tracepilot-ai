import { Badge } from '@/components/ui/badge';
import type { LogLevel } from '@/features/logs/types/log.types';
import { cn } from '@/lib/utils';

const LEVEL_STYLES: Record<LogLevel, string> = {
  TRACE: 'border-border-subtle bg-elevated text-fg-muted',
  DEBUG: 'border-sky-500/35 bg-sky-500/12 text-sky-400 light:text-sky-700',
  INFO: 'border-brand-mint/35 bg-brand-mint/12 text-brand-mint',
  WARN: 'border-status-degraded/35 bg-status-degraded/12 text-status-degraded',
  ERROR: 'border-status-critical/35 bg-status-critical/12 text-status-critical',
  FATAL: 'border-red-600/50 bg-red-600/20 text-red-400 light:text-red-700',
};

export function LogLevelBadge({ level, className }: { level: LogLevel; className?: string }) {
  return (
    <Badge
      variant="neutral"
      className={cn(
        'min-w-[54px] justify-center font-mono text-[10px] font-semibold tracking-wide',
        LEVEL_STYLES[level],
        className,
      )}
    >
      {level}
    </Badge>
  );
}
