import { AlertTriangle, CheckCircle2, Info, Sparkles, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUiStore, type ToastItem } from '@/stores/ui-store';

const VARIANT_STYLES: Record<NonNullable<ToastItem['variant']>, string> = {
  default: 'border-border-strong bg-elevated text-fg',
  success: 'border-status-healthy/40 bg-surface text-fg',
  warning: 'border-status-warning/40 bg-surface text-fg',
  error: 'border-status-critical/40 bg-surface text-fg',
  ai: 'border-ai-purple/40 bg-surface text-fg',
};

function ToastIcon({ variant = 'default' }: { variant?: ToastItem['variant'] }) {
  if (variant === 'success') {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-status-healthy" aria-hidden="true" />;
  }
  if (variant === 'warning') {
    return <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />;
  }
  if (variant === 'error') {
    return <XCircle className="h-4 w-4 shrink-0 text-status-critical" aria-hidden="true" />;
  }
  if (variant === 'ai') {
    return <Sparkles className="h-4 w-4 shrink-0 text-ai-purple" aria-hidden="true" />;
  }
  return <Info className="h-4 w-4 shrink-0 text-status-info" aria-hidden="true" />;
}

export function Toaster() {
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed bottom-4 left-4 right-4 z-[60] mx-auto flex w-auto max-w-sm flex-col gap-2 sm:bottom-5 sm:left-5 sm:right-auto sm:top-auto sm:mx-0 sm:w-full"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.variant === 'error' ? 'alert' : 'status'}
          className={cn(
            'flex items-start gap-2.5 rounded-lg border p-3.5 shadow-[var(--tp-shadow-popover)]',
            VARIANT_STYLES[toast.variant ?? 'default'],
          )}
        >
          <ToastIcon variant={toast.variant} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-fg">{toast.title}</p>
            {toast.description ? (
              <p className="mt-0.5 text-xs text-fg-secondary">{toast.description}</p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => dismissToast(toast.id)}
            className="cursor-pointer rounded p-0.5 text-fg-muted transition-colors duration-150 hover:bg-hover hover:text-fg"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
