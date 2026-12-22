import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/utils/format';
import type { HealthCheckDto } from '@/features/services/types/service.types';

export function ServiceStatusTimeline({
  checks,
  maxBars = 24,
  className,
}: {
  checks: HealthCheckDto[];
  maxBars?: number;
  className?: string;
}) {
  // Oldest -> newest left-to-right; pad with neutral missing placeholders if fewer observations exist.
  const ordered = [...checks].slice(0, maxBars).reverse();
  const paddingCount = Math.max(0, maxBars - ordered.length);

  return (
    <div
      aria-label={`Recent health history: ${ordered.length} recorded checks`}
      className={cn('flex items-center gap-[2px]', className)}
    >
      {Array.from({ length: paddingCount }).map((_, idx) => (
        <span
          key={`empty-${idx}`}
          className="h-5 w-1.5 rounded-[1px] bg-border-subtle/60"
          aria-hidden="true"
        />
      ))}
      {ordered.map((check) => {
        const isInternal =
          check.failureCategory === 'INTERNAL_ERROR' ||
          check.failureCategory === 'TARGET_DISALLOWED';
        const barColor = isInternal
          ? 'bg-fg-muted'
          : check.outcome === 'SUCCESS'
            ? 'bg-status-healthy'
            : 'bg-status-critical';
        return (
          <Tooltip key={check.id}>
            <TooltipTrigger asChild>
              <span
                tabIndex={0}
                className={cn(
                  'h-5 w-1.5 cursor-pointer rounded-[1px] transition-opacity hover:opacity-80',
                  barColor,
                )}
                aria-label={`${check.outcome} at ${formatDateTime(check.startedAt)}`}
              />
            </TooltipTrigger>
            <TooltipContent side="top" className="text-xs">
              <div className="font-medium">
                {check.outcome === 'SUCCESS' ? 'Success' : (check.failureCategory ?? 'Failure')}
              </div>
              <div className="text-fg-secondary">{formatDateTime(check.startedAt)}</div>
              <div className="text-fg-secondary">
                {check.httpStatusCode !== null ? `HTTP ${check.httpStatusCode} · ` : ''}
                {check.latencyMs} ms · {check.triggerType}
              </div>
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
