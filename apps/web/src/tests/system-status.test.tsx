import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { useAuthStore } from '@/features/auth/store/auth.store';
import SystemStatusPage from '@/pages/SystemStatusPage';

function makeReadinessBody(overrides?: {
  status?: 'ok' | 'degraded';
  redisStatus?: 'up' | 'down';
  aiStatus?: 'up' | 'unavailable';
}) {
  return {
    service: 'tracepilot-api',
    status: overrides?.status ?? 'ok',
    environment: 'test',
    timestamp: new Date().toISOString(),
    uptimeSeconds: 42.5,
    dependencies: {
      postgresql: { status: 'up', required: true, latencyMs: 5 },
      pgvector: { status: 'up', required: true, latencyMs: 3, version: '0.8.6' },
      redis: { status: overrides?.redisStatus ?? 'up', required: true, latencyMs: 4 },
      aiService: { status: overrides?.aiStatus ?? 'up', required: false, latencyMs: 7 },
    },
  };
}

function renderStatus() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: 0, gcTime: 0 } },
  });
  return render(
    <AppProviders queryClient={client}>
      <MemoryRouter>
        <SystemStatusPage />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('Phase 3A System Status Page (Real /readyz contract)', () => {
  beforeEach(() => {
    useAuthStore.setState({ status: 'unauthenticated', accessToken: null, user: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('12-13, 16-17. shows loading, then HTTP 200 ready state, supports manual refresh and auto-refresh toggle', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify(makeReadinessBody()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );

    renderStatus();
    expect(await screen.findByText('Core Platform Ready')).toBeInTheDocument();
    expect(screen.getByText('v0.8.6')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Manual refresh triggers real refetch
    await user.click(screen.getByRole('button', { name: 'Refresh system status' }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    // Auto-refresh toggle switches cleanly
    const toggle = screen.getByRole('switch', { name: /auto-refresh/i });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/Auto-refresh: OFF/i)).toBeInTheDocument();
  });

  it('14. renders Backend API Disconnected state when fetch throws', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network offline'));

    renderStatus();
    expect(await screen.findByText('Backend API Disconnected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry connection' })).toBeInTheDocument();
  });

  it('15. parses HTTP 503 partial readiness failure correctly', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(makeReadinessBody({ status: 'degraded', redisStatus: 'down' })), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderStatus();
    expect(await screen.findByText('Core Dependencies Degraded')).toBeInTheDocument();
    expect(screen.getAllByText('HTTP 503').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Unhealthy')).toBeInTheDocument();
  });
});
