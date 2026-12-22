import { cn } from '@/lib/utils';
import type { StatsRange } from '@/features/monitoring/types/monitoring.types';

const RANGES: Array<{ value: StatsRange; label: string; shortLabel: string }> = [
  { value: '5m', label: 'Last 5 minutes', shortLabel: '5m' },
  { value: '15m', label: 'Last 15 minutes', shortLabel: '15m' },
  { value: '1h', label: 'Last hour', shortLabel: '1h' },
  { value: '6h', label: 'Last 6 hours', shortLabel: '6h' },
  { value: '24h', label: 'Last 24 hours', shortLabel: '24h' },
  { value: '7d', label: 'Last 7 days', shortLabel: '7d' },
  { value: '30d', label: 'Last 30 days', shortLabel: '30d' },
];

export function TimeRangeSelector({
  value,
  onChange,
}: {
  value: StatsRange;
  onChange: (next: StatsRange) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Monitoring time range"
      className="inline-flex h-8 items-center rounded-md border border-border-subtle bg-elevated p-0.5"
    >
      {RANGES.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            aria-label={item.label}
            aria-pressed={active}
            onClick={() => onChange(item.value)}
            className={cn(
              'h-7 cursor-pointer rounded px-2.5 text-xs font-medium transition-colors duration-150',
              active ? 'bg-surface text-fg shadow-sm' : 'text-fg-secondary hover:text-fg',
            )}
          >
            {item.shortLabel}
          </button>
        );
      })}
    </div>
  );
}
