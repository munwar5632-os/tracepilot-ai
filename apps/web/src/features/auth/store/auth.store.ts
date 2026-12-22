import { create } from 'zustand';
import type { AuthStatus, AuthUser } from '@/features/auth/types/auth.types';

interface AuthState {
  status: AuthStatus;
  accessToken: string | null;
  user: AuthUser | null;
  pendingEmail: string | null;
  errorMessage: string | null;
  sessionEpoch: number;
  setSession: (params: { accessToken: string; user: AuthUser }) => void;
  setAccessToken: (accessToken: string) => void;
  setUser: (user: AuthUser) => void;
  setStatus: (status: AuthStatus, errorMessage?: string | null) => void;
  setPendingEmail: (email: string | null) => void;
  clearSession: (
    status?: 'unauthenticated' | 'temporarily-unavailable',
    errorMessage?: string | null,
  ) => void;
  bumpEpoch: () => number;
}

/**
 * NON-PERSISTED in-memory authentication store.
 * Access tokens and user credentials MUST NEVER be written to localStorage,
 * sessionStorage, IndexedDB, URLs, or persisted caches.
 */
export const useAuthStore = create<AuthState>()((set, get) => ({
  status: 'initializing',
  accessToken: null,
  user: null,
  pendingEmail: null,
  errorMessage: null,
  sessionEpoch: 0,
  setSession: ({ accessToken, user }) =>
    set({
      accessToken,
      user,
      status: user.emailVerified ? 'authenticated' : 'verification-required',
      errorMessage: null,
      pendingEmail: user.emailVerified ? null : user.email,
    }),
  setAccessToken: (accessToken) => set({ accessToken }),
  setUser: (user) =>
    set({
      user,
      status: user.emailVerified ? 'authenticated' : 'verification-required',
      errorMessage: null,
      pendingEmail: user.emailVerified ? null : user.email,
    }),
  setStatus: (status, errorMessage = null) => set({ status, errorMessage }),
  setPendingEmail: (pendingEmail) => set({ pendingEmail }),
  clearSession: (status = 'unauthenticated', errorMessage = null) =>
    set((state) => ({
      accessToken: null,
      user: null,
      status,
      errorMessage,
      sessionEpoch: state.sessionEpoch + 1,
    })),
  bumpEpoch: () => {
    const next = get().sessionEpoch + 1;
    set({ sessionEpoch: next });
    return next;
  },
}));
