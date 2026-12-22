import { useAuthStore } from '@/features/auth/store/auth.store';
import type { RefreshResponseData } from '@/features/auth/types/auth.types';
import { webEnv } from '@/lib/env';

export type RefreshResult =
  | {
      outcome: 'refreshed';
      accessToken: string;
      expiresIn: number;
      user?: RefreshResponseData['user'];
    }
  | { outcome: 'unauthorized' }
  | { outcome: 'unavailable'; message: string }
  | { outcome: 'aborted' };

type AuthBroadcastMessage =
  { type: 'logout'; at: number } | { type: 'account-changed'; at: number };

const REFRESH_LOCK_NAME = 'tracepilot-auth-refresh';
const BROADCAST_CHANNEL_NAME = 'tracepilot-auth-events';
const REFRESH_TIMEOUT_MS = 10_000;

let inFlightPromise: Promise<RefreshResult> | null = null;
let broadcastChannel: BroadcastChannel | null = null;
const eventListeners = new Set<(event: AuthBroadcastMessage) => void>();

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    broadcastChannel.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data;
      if (
        typeof data === 'object' &&
        data !== null &&
        'type' in data &&
        ((data as AuthBroadcastMessage).type === 'logout' ||
          (data as AuthBroadcastMessage).type === 'account-changed')
      ) {
        const msg = data as AuthBroadcastMessage;
        for (const listener of eventListeners) {
          listener(msg);
        }
      }
    };
  }
  return broadcastChannel;
}

/**
 * Broadcasts non-sensitive session lifecycle signals to sibling tabs.
 * Never includes access tokens, refresh tokens, or credentials.
 */
export function broadcastAuthEvent(type: AuthBroadcastMessage['type']): void {
  const channel = getBroadcastChannel();
  if (!channel) return;
  try {
    channel.postMessage({ type, at: Date.now() } satisfies AuthBroadcastMessage);
  } catch {
    // Ignore closed channel errors
  }
}

export function subscribeAuthEvents(listener: (event: AuthBroadcastMessage) => void): () => void {
  getBroadcastChannel();
  eventListeners.add(listener);
  return () => {
    eventListeners.delete(listener);
  };
}

async function performRawRefresh(epochAtStart: number): Promise<RefreshResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);

  try {
    const response = await fetch(`${webEnv.apiUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'X-TracePilot-CSRF': '1',
      },
      signal: controller.signal,
    });

    // If logout/reset/account switch happened while refresh was in flight, discard stale result.
    if (useAuthStore.getState().sessionEpoch !== epochAtStart) {
      return { outcome: 'aborted' };
    }

    if (response.status === 401 || response.status === 403) {
      return { outcome: 'unauthorized' };
    }

    if (!response.ok) {
      return {
        outcome: 'unavailable',
        message: 'Authentication service is temporarily unavailable.',
      };
    }

    const body = (await response.json()) as {
      success?: boolean;
      data?: Partial<RefreshResponseData>;
    };

    if (useAuthStore.getState().sessionEpoch !== epochAtStart) {
      return { outcome: 'aborted' };
    }

    if (!body?.success || typeof body.data?.accessToken !== 'string') {
      return { outcome: 'unauthorized' };
    }

    useAuthStore.getState().setAccessToken(body.data.accessToken);
    return {
      outcome: 'refreshed',
      accessToken: body.data.accessToken,
      expiresIn: typeof body.data.expiresIn === 'number' ? body.data.expiresIn : 900,
      user: body.data.user,
    };
  } catch (err) {
    if (useAuthStore.getState().sessionEpoch !== epochAtStart) {
      return { outcome: 'aborted' };
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      outcome: 'unavailable',
      message: isAbort ? 'Session check timed out.' : 'Unable to reach the authentication service.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runWithCrossTabLock(epochAtStart: number): Promise<RefreshResult> {
  // Web Locks API serializes refresh rotation across tabs so parallel tabs never replay
  // the same consumed HttpOnly cookie and accidentally trigger family revocation.
  if (
    typeof navigator !== 'undefined' &&
    navigator.locks &&
    typeof navigator.locks.request === 'function'
  ) {
    return navigator.locks.request(REFRESH_LOCK_NAME, async () => {
      if (useAuthStore.getState().sessionEpoch !== epochAtStart) {
        return { outcome: 'aborted' as const };
      }
      return performRawRefresh(epochAtStart);
    });
  }

  // Safe conservative fallback when Web Locks API is unavailable.
  return performRawRefresh(epochAtStart);
}

/**
 * Single-flight refresh manager.
 * Guarantees at most ONE concurrent /auth/refresh call per tab and coordinates across tabs.
 */
export function refreshAccessToken(): Promise<RefreshResult> {
  if (inFlightPromise) {
    return inFlightPromise;
  }

  const epochAtStart = useAuthStore.getState().sessionEpoch;
  const promise = runWithCrossTabLock(epochAtStart).finally(() => {
    if (inFlightPromise === promise) {
      inFlightPromise = null;
    }
  });

  inFlightPromise = promise;
  return promise;
}

/**
 * Test helper: clears any pending promise reference between isolated unit tests.
 */
export function resetRefreshManagerForTests(): void {
  inFlightPromise = null;
}
