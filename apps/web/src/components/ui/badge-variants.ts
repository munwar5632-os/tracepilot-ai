import { cva } from 'class-variance-authority';

export const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-colors duration-150',
  {
    variants: {
      variant: {
        healthy: 'border-status-healthy/30 bg-status-healthy/12 text-status-healthy',
        warning: 'border-status-warning/35 bg-status-warning/12 text-status-warning',
        critical: 'border-status-critical/35 bg-status-critical/12 text-status-critical',
        info: 'border-status-info/35 bg-status-info/12 text-status-info',
        ai: 'border-ai-purple/35 bg-ai-purple/12 text-ai-purple',
        mint: 'border-brand-mint/35 bg-brand-mint/12 text-brand-mint',
        neutral: 'border-border-subtle bg-elevated text-fg-secondary',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);
