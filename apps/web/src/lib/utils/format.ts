import type { EnvironmentType } from '@/types/domain';

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffMs = date.getTime() - Date.now();
  if (Number.isNaN(diffMs)) return '—';
  const absSec = Math.round(Math.abs(diffMs) / 1000);
  if (absSec < 60) return 'just now';
  const absMin = Math.round(absSec / 60);
  if (absMin < 60) return `${absMin}m ago`;
  const absHr = Math.round(absMin / 60);
  if (absHr < 24) return `${absHr}h ago`;
  const absDay = Math.round(absHr / 24);
  if (absDay < 30) return `${absDay}d ago`;
  return formatDate(iso);
}

export const ENVIRONMENT_TYPE_LABELS: Record<EnvironmentType, string> = {
  DEVELOPMENT: 'Development',
  STAGING: 'Staging',
  PRODUCTION: 'Production',
  CUSTOM: 'Custom',
};

export function getEnvironmentDotClass(type: EnvironmentType): string {
  switch (type) {
    case 'DEVELOPMENT':
      return 'bg-sky-400';
    case 'STAGING':
      return 'bg-status-warning';
    case 'PRODUCTION':
      return 'bg-status-healthy';
    case 'CUSTOM':
    default:
      return 'bg-ai-purple';
  }
}

export function getEnvironmentBadgeClass(type: EnvironmentType): string {
  switch (type) {
    case 'DEVELOPMENT':
      return 'border-sky-500/35 bg-sky-500/12 text-sky-600 dark:text-sky-400';
    case 'STAGING':
      return 'border-status-warning/35 bg-status-warning/12 text-status-warning';
    case 'PRODUCTION':
      return 'border-status-healthy/35 bg-status-healthy/12 text-status-healthy';
    case 'CUSTOM':
    default:
      return 'border-ai-purple/35 bg-ai-purple/12 text-ai-purple';
  }
}
