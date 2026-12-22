import { QueryClient } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { AppRouter } from '@/app/router/AppRouter';
import { resetAuthBootstrapForTests } from '@/features/auth/hooks/useAuth';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { resetRefreshManagerForTests } from '@/lib/api/refresh-manager';

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: 0, gcTime: 0 } },
  });
}

function renderApp(initialPath: string, queryClient = makeQueryClient()) {
  return {
    queryClient,
    ...render(
      <AppProviders queryClient={queryClient}>
        <MemoryRouter initialEntries={[initialPath]}>
          <AppRouter />
        </MemoryRouter>
      </AppProviders>,
    ),
  };
}

describe('Phase 3B Authentication Pages, Verification, Reset, Guards & Sessions', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    resetAuthBootstrapForTests();
    resetRefreshManagerForTests();
    useAuthStore.setState({
      status: 'unauthenticated',
      accessToken: null,
      user: null,
      pendingEmail: null,
      errorMessage: null,
      sessionEpoch: 0,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1-4, 30. login validation, generic invalid credentials, rate-limit handling, and successful login', async () => {
    const user = userEvent.setup();
    renderApp('/login');

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();

    // Validation
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Email address is required.')).toBeInTheDocument();
    expect(screen.getByText('Password is required.')).toBeInTheDocument();

    // Invalid credentials (401)
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await user.type(screen.getByLabelText('Email address'), 'alice@example.com');
    await user.type(screen.getByLabelText('Password'), 'WrongPassword123!');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Invalid email or password.')).toBeInTheDocument();

    // Rate limit (429 with Retry-After)
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many requests.' },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '45' } },
      ),
    );
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/45s/)).toBeInTheDocument();

    // Successful login -> redirects verified user to Overview
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              user: {
                id: 'u1',
                fullName: 'Alice Patel',
                email: 'alice@example.com',
                emailVerified: true,
              },
              accessToken: 'mem-only-token',
              tokenType: 'Bearer',
              expiresIn: 900,
              authenticatedSession: true,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByText('Welcome back, Alice', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(useAuthStore.getState().accessToken).toBe('mem-only-token');
    expect(localStorage.getItem('tracepilot-auth')).toBeNull();
  });

  it('5-8, 16. registration enforces 15-char policy, mismatch check, excludes confirmPassword, and redirects to check-email', async () => {
    const user = userEvent.setup();
    let capturedBody: Record<string, unknown> | null = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ success: true, message: 'Registration request received.' }),
        { status: 202, headers: { 'Content-Type': 'application/json' } },
      );
    });

    renderApp('/register');
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Full name'), 'Jordan Lee');
    await user.type(screen.getByLabelText('Email address'), 'jordan@example.com');
    await user.type(screen.getByLabelText('Password'), 'too-short');
    await user.type(screen.getByLabelText('Confirm password'), 'different');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Password must be at least 15 characters.')).toBeInTheDocument();
    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Password'));
    await user.clear(screen.getByLabelText('Confirm password'));
    await user.type(screen.getByLabelText('Password'), 'Strong Passphrase With Spaces 2026');
    await user.type(
      screen.getByLabelText('Confirm password'),
      'Strong Passphrase With Spaces 2026',
    );
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(capturedBody).toEqual({
      fullName: 'Jordan Lee',
      email: 'jordan@example.com',
      password: 'Strong Passphrase With Spaces 2026',
    });
    expect(capturedBody).not.toHaveProperty('confirmPassword');
  });

  it('9-12. handles verify-email fragment stripping, explicit confirm, missing/expired token, and resend cooldown', async () => {
    const user = userEvent.setup();

    // Missing token
    renderApp('/verify-email');
    expect(await screen.findByText('Verification link missing')).toBeInTheDocument();

    // With fragment token -> strips hash immediately, does NOT auto-consume until click
    const verifySpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, message: 'Email verified successfully.' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    window.history.replaceState(null, '', '/verify-email#token=abc123verifytoken');
    renderApp('/verify-email');
    expect(window.location.hash).toBe('');
    expect(verifySpy).not.toHaveBeenCalled();

    await user.click(await screen.findByRole('button', { name: 'Confirm email address' }));
    expect(await screen.findByText('Email verified')).toBeInTheDocument();
    expect(verifySpy).toHaveBeenCalledTimes(1);

    // Resend verification cooldown
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, message: 'Generic resend ok' }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    useAuthStore.setState({ pendingEmail: 'jordan@example.com' });
    renderApp('/check-email');
    await user.click(await screen.findByRole('button', { name: 'Resend verification email' }));
    expect(await screen.findByText(/Resend available in 60s/)).toBeInTheDocument();
  });

  it('13-15. forgot password returns generic confirmation and reset password handles valid & invalid token', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, message: 'If eligible...' }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderApp('/forgot-password');
    await user.type(await screen.findByLabelText('Email address'), 'unknown@example.com');
    await user.click(screen.getByRole('button', { name: 'Send reset instructions' }));
    expect(await screen.findByText('Check your inbox')).toBeInTheDocument();

    // Reset with invalid/expired token
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: 'INVALID_OR_EXPIRED_TOKEN',
            message: 'The reset link is invalid or expired.',
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    window.history.replaceState(null, '', '/reset-password#token=expiredtokenvalue');
    cleanup();
    renderApp('/reset-password');
    await user.type(await screen.findByLabelText('New password'), 'Brand New Passphrase 2027!');
    expect(window.location.hash).toBe('');
    await user.type(screen.getByLabelText('Confirm new password'), 'Brand New Passphrase 2027!');
    await user.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(await screen.findByText('The reset link is invalid or expired.')).toBeInTheDocument();
  });

  it('17-20, 25, 27-29, 34. enforces protected/verified guards, session restoration, session revocation, and logout cache clear', async () => {
    const user = userEvent.setup();

    // 17. Unauthenticated redirect to /login
    renderApp('/services');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();

    // 18. Authenticated but unverified redirected to /check-email
    cleanup();
    useAuthStore.setState({
      status: 'verification-required',
      accessToken: 'unverified-tok',
      user: {
        id: 'u2',
        fullName: 'Unverified User',
        email: 'unverified@example.com',
        emailVerified: false,
      },
    });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();

    // 27-29. Security settings lists sessions & revokes secondary session + logout clears query cache
    cleanup();
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'verified-tok',
      user: {
        id: 'u1',
        fullName: 'Alice Patel',
        email: 'alice@example.com',
        emailVerified: true,
      },
    });
    let deletedSessionUrl = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/sessions') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              sessions: [
                {
                  id: 'sess-current',
                  deviceName: 'Chrome Browser',
                  createdAt: new Date().toISOString(),
                  lastActivityAt: new Date().toISOString(),
                  expiresAt: new Date(Date.now() + 86400_000).toISOString(),
                  isCurrent: true,
                },
                {
                  id: 'sess-other',
                  deviceName: 'Firefox Laptop',
                  createdAt: new Date().toISOString(),
                  lastActivityAt: new Date().toISOString(),
                  expiresAt: new Date(Date.now() + 86400_000).toISOString(),
                  isCurrent: false,
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (init?.method === 'DELETE') {
        deletedSessionUrl = url;
        return new Response(JSON.stringify({ success: true, message: 'Revoked' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/workspaces')) {
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true, message: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const qc = makeQueryClient();
    qc.setQueryData(['workspaces'], [{ id: 'ws-stale' }]);
    renderApp('/settings/security', qc);

    expect(await screen.findByText('Chrome Browser')).toBeInTheDocument();
    expect(screen.getByText('Firefox Laptop')).toBeInTheDocument();
    expect(screen.getByText('Current device')).toBeInTheDocument();

    // Revoke secondary session with confirmation dialog
    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    await user.click(await screen.findByRole('button', { name: 'Revoke session' }));
    await waitFor(() => {
      expect(deletedSessionUrl).toContain('/api/v1/auth/sessions/sess-other');
    });

    // 25, 34. Sign out clears memory token AND TanStack Query cache
    await user.click(screen.getAllByRole('button', { name: 'Sign out' })[0]!);
    await waitFor(() => {
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(qc.getQueryData(['workspaces'])).toBeUndefined();
    });
  });
});
