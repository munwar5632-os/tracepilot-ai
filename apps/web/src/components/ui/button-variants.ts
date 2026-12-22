import { cva } from 'class-variance-authority';

export const buttonVariants = cva(
  'inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[background-color,border-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-mint focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-brand-mint text-brand-mint-fg hover:opacity-90',
        secondary: 'border border-border-subtle bg-elevated text-fg hover:bg-hover',
        outline: 'border border-border-strong bg-transparent text-fg hover:bg-elevated',
        ghost: 'text-fg-secondary hover:bg-elevated hover:text-fg',
        destructive: 'bg-status-critical text-white hover:opacity-90',
        ai: 'border border-ai-purple/40 bg-ai-purple/15 text-ai-purple hover:bg-ai-purple/20',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-10 rounded-md px-5',
        icon: 'h-9 w-9',
        'icon-sm': 'h-8 w-8',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);
