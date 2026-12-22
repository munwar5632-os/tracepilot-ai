import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type ThemeMode = 'dark' | 'light';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'warning' | 'error' | 'ai';
  durationMs?: number;
}

interface UiState {
  theme: ThemeMode;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  commandPaletteOpen: boolean;
  toasts: ToastItem[];
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  setMobileNavOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  pushToast: (toast: Omit<ToastItem, 'id'>) => string;
  dismissToast: (id: string) => void;
}

let toastSeq = 0;

/**
 * Client-only UI preferences store.
 * Persists strictly non-sensitive preferences (theme, sidebarCollapsed).
 * Never stores access tokens, refresh tokens, passwords, or user session data.
 */
export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: 'dark',
      sidebarCollapsed: false,
      mobileNavOpen: false,
      commandPaletteOpen: false,
      toasts: [],
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebar: () => set({ sidebarCollapsed: !get().sidebarCollapsed }),
      setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
      setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
      pushToast: (toast) => {
        const variant = toast.variant ?? 'default';
        const existing = get().toasts;
        // Deduplicate identical active success/default notifications to avoid noise.
        if (
          (variant === 'success' || variant === 'default') &&
          existing.some(
            (t) =>
              t.variant === variant &&
              t.title === toast.title &&
              (t.description ?? '') === (toast.description ?? ''),
          )
        ) {
          return existing[existing.length - 1]?.id ?? '';
        }
        const id = `toast-${++toastSeq}-${Date.now()}`;
        const item: ToastItem = { ...toast, variant, id };
        // Keep at most 2 simultaneous visible toast notifications.
        set((state) => ({ toasts: [...state.toasts.slice(-1), item] }));
        const defaultDuration = variant === 'success' ? 3000 : variant === 'error' ? 5000 : 3500;
        const duration = toast.durationMs ?? defaultDuration;
        if (duration > 0) {
          setTimeout(() => {
            get().dismissToast(id);
          }, duration);
        }
        return id;
      },
      dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
    }),
    {
      name: 'tracepilot-ui-prefs',
      storage: createJSONStorage(() => localStorage),
      // Persist ONLY non-sensitive UI preferences.
      partialize: (state) => ({
        theme: state.theme,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
    },
  ),
);
