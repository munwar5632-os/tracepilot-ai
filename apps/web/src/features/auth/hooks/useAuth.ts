import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { authApi } from '@/features/auth/api/auth.api';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { ApiError } from '@/lib/api/api-error';
import {
  broadcastAuthEvent,
  refreshAccessToken,
  subscribeAuthEvents,
} from '@/lib/api/refresh-manager';

let bootstrapStarted = false;

/**
 * Restores an authenticated session on app startup using the HttpOnly refresh cookie.
 * Runs once per mount lifecycle; never stores tokens in persistent browser storage.
 */
export function useAuthBootstrap(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    const unsubscribe = subscribeAuthEvents((event) => {
      if (event.type === 'logout' || event.type === 'account-changed') {
        useAuthStore.getState().clearSession('unauthenticated');
        queryClient.clear();
      }
    });
    return unsubscribe;
  }, [queryClient]);

  useEffect(() => {
    if (bootstrapStarted) return;
    if (useAuthStore.getState().status !== 'initializing') return;
    bootstrapStarted = true;

    const epochAtStart = useAuthStore.getState().sessionEpoch;

    void (async () => {
      const refresh = await refreshAccessToken();

      // Ignore stale result if user logged in/out while startup restore ran.
      if (useAuthStore.getState().sessionEpoch !== epochAtStart) {
        return;
      }

      if (refresh.outcome === 'aborted') {
        return;
      }

      if (refresh.outcome === 'unauthorized') {
        useAuthStore.getState().clearSession('unauthenticated');
        return;
      }

      if (refresh.outcome === 'unavailable') {
        useAuthStore.getState().clearSession('temporarily-unavailable', refresh.message);
        return;
      }

      try {
        const me = await authApi.getMe();
        if (useAuthStore.getState().sessionEpoch !== epochAtStart) return;
        useAuthStore.getState().setUser(me.data.user);
      } catch (err) {
        if (useAuthStore.getState().sessionEpoch !== epochAtStart) return;
        if (err instanceof ApiError && err.isUnavailable) {
          useAuthStore.getState().clearSession('temporarily-unavailable', err.message);
        } else {
          useAuthStore.getState().clearSession('unauthenticated');
        }
      }
    })();
  }, []);
}

export function resetAuthBootstrapForTests(): void {
  bootstrapStarted = false;
}

export function useAuth() {
  const queryClient = useQueryClient();
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const pendingEmail = useAuthStore((s) => s.pendingEmail);
  const errorMessage = useAuthStore((s) => s.errorMessage);

  const retrySessionRestore = useCallback(async () => {
    useAuthStore.getState().setStatus('initializing');
    const epochAtStart = useAuthStore.getState().sessionEpoch;
    const refresh = await refreshAccessToken();
    if (useAuthStore.getState().sessionEpoch !== epochAtStart) return;
    if (refresh.outcome === 'refreshed') {
      try {
        const me = await authApi.getMe();
        if (useAuthStore.getState().sessionEpoch !== epochAtStart) return;
        useAuthStore.getState().setUser(me.data.user);
      } catch (err) {
        if (err instanceof ApiError && err.isUnavailable) {
          useAuthStore.getState().clearSession('temporarily-unavailable', err.message);
        } else {
          useAuthStore.getState().clearSession('unauthenticated');
        }
      }
    } else if (refresh.outcome === 'unavailable') {
      useAuthStore.getState().clearSession('temporarily-unavailable', refresh.message);
    } else if (refresh.outcome === 'unauthorized') {
      useAuthStore.getState().clearSession('unauthenticated');
    }
  }, []);

  const logout = useCallback(async () => {
    // Bump epoch and clear local state immediately so any in-flight refresh result is ignored.
    useAuthStore.getState().clearSession('unauthenticated');
    queryClient.clear();
    broadcastAuthEvent('logout');
    try {
      await authApi.logout();
    } catch {
      // Backend logout is best-effort after local session clearing.
    }
  }, [queryClient]);

  const logoutAll = useCallback(async () => {
    const token = useAuthStore.getState().accessToken;
    try {
      if (token) {
        await authApi.logoutAll();
      }
    } finally {
      useAuthStore.getState().clearSession('unauthenticated');
      queryClient.clear();
      broadcastAuthEvent('logout');
    }
  }, [queryClient]);

  return {
    status,
    user,
    pendingEmail,
    errorMessage,
    isAuthenticated: status === 'authenticated' || status === 'verification-required',
    isVerified: status === 'authenticated' && Boolean(user?.emailVerified),
    retrySessionRestore,
    logout,
    logoutAll,
  };
}
