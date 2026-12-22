import { useAuthStore } from '@/features/auth/store/auth.store';
import { webEnv } from '@/lib/env';
import { ApiError, type ApiErrorFieldDetail } from './api-error';
import { broadcastAuthEvent, refreshAccessToken } from './refresh-manager';

export interface ApiRequestOptions {
  method?: 'GET' | 'HEAD' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  withCredentials?: boolean;
  csrf?: boolean;
  auth?: boolean;
  /**
   * Non-idempotent mutations are NOT automatically replayed after token refresh
   * unless the caller explicitly marks them safe to retry.
   */
  retryOnAuthFailure?: boolean;
  onAuthLost?: () => void;
}

const DEFAULT_TIMEOUT_MS = 12_000;

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const parsed = Number(headerValue);
  return Number.isFinite(parsed) && parsed > 0 ? Math.ceil(parsed) : undefined;
}

function buildUrl(path: string): string {
  // Never attach credentials or bearer tokens to external URLs.
  if (/^https?:\/\//i.test(path)) {
    throw new Error('apiRequest accepts relative API paths only.');
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${webEnv.apiUrl}${normalized}`;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  const retryAfterSeconds = parseRetryAfter(response.headers.get('retry-after'));
  let code = `HTTP_${response.status}`;
  let message = response.statusText || 'Request failed.';
  let requestId: string | undefined;
  let details: ApiErrorFieldDetail[] | undefined;

  try {
    const json = (await response.json()) as {
      requestId?: string;
      error?: {
        code?: string;
        message?: string;
        details?: ApiErrorFieldDetail[];
        requestId?: string;
      };
    };
    if (json?.error) {
      if (json.error.code) code = json.error.code;
      if (json.error.message) message = json.error.message;
      if (Array.isArray(json.error.details)) details = json.error.details;
      requestId = json.error.requestId ?? json.requestId;
    } else if (json?.requestId) {
      requestId = json.requestId;
    }
  } catch {
    // Non-JSON error body
  }

  return new ApiError({
    message,
    status: response.status,
    code,
    requestId,
    retryAfterSeconds,
    details,
  });
}

async function executeFetch(
  url: string,
  options: ApiRequestOptions,
  accessToken: string | null,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort('timeout'), timeoutMs);

  const onExternalAbort = () => controller.abort('caller');
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.csrf) {
    headers['X-TracePilot-CSRF'] = '1';
  }
  if (options.auth && accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  try {
    return await fetch(url, {
      method: options.method ?? 'GET',
      credentials: options.withCredentials ? 'include' : 'same-origin',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted && controller.signal.reason === 'timeout') {
      throw new ApiError({
        message: 'Request timed out.',
        status: 0,
        code: 'TIMEOUT',
        isTimeout: true,
      });
    }
    if (controller.signal.aborted) {
      throw err;
    }
    throw new ApiError({
      message: 'Unable to reach the server.',
      status: 0,
      code: 'NETWORK_ERROR',
      isNetworkError: true,
    });
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const url = buildUrl(path);
  const method = options.method ?? 'GET';
  const isIdempotent = method === 'GET' || method === 'HEAD';
  const canRefresh = Boolean(options.auth) && !path.startsWith('/api/v1/auth/refresh');
  const allowReplay = Boolean(options.retryOnAuthFailure ?? isIdempotent);

  const epochBefore = useAuthStore.getState().sessionEpoch;
  const initialToken = options.auth ? useAuthStore.getState().accessToken : null;

  let response = await executeFetch(url, options, initialToken);

  if (response.status === 401 && canRefresh && allowReplay) {
    const refreshResult = await refreshAccessToken();

    if (refreshResult.outcome === 'aborted') {
      throw new ApiError({
        message: 'Session ended.',
        status: 401,
        code: 'UNAUTHORIZED',
      });
    }

    if (refreshResult.outcome === 'refreshed') {
      if (useAuthStore.getState().sessionEpoch !== epochBefore) {
        throw new ApiError({
          message: 'Session ended.',
          status: 401,
          code: 'UNAUTHORIZED',
        });
      }
      // Retry original request AT MOST ONCE with the fresh access token.
      response = await executeFetch(url, options, refreshResult.accessToken);
    } else if (refreshResult.outcome === 'unauthorized') {
      useAuthStore.getState().clearSession('unauthenticated');
      broadcastAuthEvent('logout');
      options.onAuthLost?.();
      throw new ApiError({
        message: 'Your session has expired. Please sign in again.',
        status: 401,
        code: 'SESSION_EXPIRED',
      });
    } else {
      // Temporary outage — preserve user context and surface 503 cleanly.
      throw new ApiError({
        message: refreshResult.message,
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
      });
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
