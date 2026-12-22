import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { getSafeRedirectPath } from '@/features/auth/utils/redirect';
import { apiRequest } from '@/lib/api/client';
import { refreshAccessToken, resetRefreshManagerForTests } from '@/lib/api/refresh-manager';

describe('Phase 3B Single-Flight Refresh, Token Safety & Redirect Validation', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetRefreshManagerForTests();
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'expired-token',
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Alice Tester',
        email: 'alice@example.com',
        emailVerified: true,
      },
      pendingEmail: null,
      errorMessage: null,
      sessionEpoch: 0,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('21-22. deduplicates parallel protected 401 failures into ONE single-flight refresh call', async () => {
    let refreshCalls = 0;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 30));
        return new Response(
          JSON.stringify({
            success: true,
            data: { accessToken: 'fresh-token-123', tokenType: 'Bearer', expiresIn: 900 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (authHeader === 'Bearer fresh-token-123') {
        return new Response(JSON.stringify({ success: true, data: { ok: true } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const [r1, r2, r3] = await Promise.all([
      apiRequest<{ success: boolean }>('/api/v1/auth/me', { auth: true }),
      apiRequest<{ success: boolean }>('/api/v1/auth/sessions', { auth: true }),
      apiRequest<{ success: boolean }>('/api/v1/workspaces', { auth: true }),
    ]);

    expect(r1.success).toBe(true);
    expect(r2.success).toBe(true);
    expect(r3.success).toBe(true);
    expect(refreshCalls).toBe(1);
    expect(fetchSpy).toHaveBeenCalled();
    // 32. Zero tokens persisted in Web Storage
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('23-24. clears session on failed refresh without looping and skips refresh on 403', async () => {
    let refreshCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCalls += 1;
        return new Response(
          JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    });

    await expect(apiRequest('/api/v1/auth/me', { auth: true })).rejects.toThrow(/expired/i);
    expect(refreshCalls).toBe(1);
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().accessToken).toBeNull();

    // 403 MUST NOT trigger refresh
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: false, error: { code: 'FORBIDDEN', message: 'Denied' } }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await expect(apiRequest('/api/v1/workspaces/123', { auth: true })).rejects.toThrow('Denied');
    expect(refreshCalls).toBe(1);
  });

  it('26. ignores stale refresh result if logout happens while refresh is in flight', async () => {
    let resolveRefresh!: (res: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    const pending = refreshAccessToken();
    // User logs out before the refresh resolves!
    useAuthStore.getState().clearSession('unauthenticated');

    resolveRefresh(
      new Response(
        JSON.stringify({
          success: true,
          data: { accessToken: 'stale-token-should-be-dropped', expiresIn: 900 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await pending;
    expect(result.outcome).toBe('aborted');
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().status).toBe('unauthenticated');
  });

  it('31. surfaces temporarily-unavailable on network error during refresh instead of wiping state', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network down'));
    const result = await refreshAccessToken();
    expect(result.outcome).toBe('unavailable');
  });

  it('does not blindly replay non-idempotent POST mutations after 401', async () => {
    let postCalls = 0;
    let refreshCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCalls += 1;
        return new Response(JSON.stringify({ success: true, data: { accessToken: 'new-tok' } }), {
          status: 200,
        });
      }
      if (init?.method === 'POST') postCalls += 1;
      return new Response(
        JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    });

    await expect(
      apiRequest('/api/v1/workspaces', { method: 'POST', auth: true, body: { name: 'X' } }),
    ).rejects.toThrow();
    expect(postCalls).toBe(1);
    expect(refreshCalls).toBe(0);
  });

  it('33. validates safe internal redirects and rejects external open redirects', () => {
    expect(getSafeRedirectPath('/settings/security')).toBe('/settings/security');
    expect(getSafeRedirectPath('/system-status?tab=all')).toBe('/system-status?tab=all');
    expect(getSafeRedirectPath('https://evil.example/steal')).toBe('/');
    expect(getSafeRedirectPath('//evil.example/steal')).toBe('/');
    expect(getSafeRedirectPath('javascript:alert(1)')).toBe('/');
    expect(getSafeRedirectPath('/login')).toBe('/');
    expect(getSafeRedirectPath('/register')).toBe('/');
  });
});
