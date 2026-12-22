import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { AppRouter } from '@/app/router/AppRouter';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { useUiStore } from '@/stores/ui-store';

function renderAtRoute(initialPath: string) {
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={[initialPath]}>
        <AppRouter />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('Phase 3A/3B App Shell, Navigation, Theme, Command Palette & Routing', () => {
  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState({
      theme: 'dark',
      sidebarCollapsed: false,
      mobileNavOpen: false,
      commandPaletteOpen: false,
      toasts: [],
    });
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'test-access-token',
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Jordan Patel',
        email: 'jordan@example.com',
        emailVerified: true,
      },
      pendingEmail: null,
      errorMessage: null,
      sessionEpoch: 0,
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1-3. renders shell with sidebar sections, expands/collapses, persists collapse, and marks active route', async () => {
    const user = userEvent.setup();
    renderAtRoute('/');

    expect(await screen.findByText('Welcome back, Jordan')).toBeInTheDocument();
    expect(screen.getByText('General')).toBeInTheDocument();
    expect(screen.getByText('Management')).toBeInTheDocument();

    // Active nav item on "/"
    const overviewLink = screen.getByRole('link', { name: 'Overview' });
    expect(overviewLink).toHaveAttribute('aria-current', 'page');

    // Collapse sidebar & verify persistence
    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    expect(sidebar).toHaveAttribute('data-collapsed', 'false');
    await user.click(screen.getByTestId('sidebar-collapse-toggle'));
    expect(sidebar).toHaveAttribute('data-collapsed', 'true');
    const persisted = JSON.parse(localStorage.getItem('tracepilot-ui-prefs') || '{}') as {
      state?: { sidebarCollapsed?: boolean };
    };
    expect(persisted.state?.sidebarCollapsed).toBe(true);

    // Expand back
    await user.click(screen.getByTestId('sidebar-collapse-toggle'));
    expect(sidebar).toHaveAttribute('data-collapsed', 'false');
  });

  it('4-5. toggles theme between dark and light and persists non-sensitive preference only', async () => {
    const user = userEvent.setup();
    renderAtRoute('/');
    await screen.findByText('Welcome back, Jordan');

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    await user.click(screen.getByTestId('theme-toggle'));
    expect(document.documentElement.classList.contains('light')).toBe(true);

    const raw = localStorage.getItem('tracepilot-ui-prefs') || '';
    expect(raw).toContain('"theme":"light"');
    expect(raw).not.toContain('token');
    expect(raw).not.toContain('password');
  });

  it('6. opens and closes mobile navigation drawer', async () => {
    const user = userEvent.setup();
    renderAtRoute('/');
    await screen.findByText('Welcome back, Jordan');

    await user.click(screen.getByTestId('mobile-nav-trigger'));
    expect(await screen.findByRole('dialog', { name: 'Navigation menu' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close navigation menu' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Navigation menu' })).not.toBeInTheDocument();
    });
  });

  it('7-8. opens command palette with Ctrl+K, navigates with keyboard, and dismisses with Escape', async () => {
    const user = userEvent.setup();
    renderAtRoute('/');
    await screen.findByText('Welcome back, Jordan');

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByRole('combobox');
    expect(input).toHaveFocus();

    // Escape dismisses
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    });

    // Re-open with Cmd+K, filter to "System Status", navigate with Enter
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const searchInput = await screen.findByRole('combobox');
    await user.type(searchInput, 'System Status');
    fireEvent.keyDown(searchInput, { key: 'Enter' });

    expect(await screen.findByRole('heading', { name: 'System Status' })).toBeInTheDocument();
  });

  it('19-20. handles unknown routes with 404 page and isolates crashes with ErrorBoundary', async () => {
    renderAtRoute('/non-existent-route-xyz');
    expect(await screen.findByText('Page not found (404)')).toBeInTheDocument();

    const Boom = () => {
      throw new Error('Controlled render boom');
    };
    render(
      <AppProviders>
        <ErrorBoundary fallbackTitle="Boundary caught">
          <Boom />
        </ErrorBoundary>
      </AppProviders>,
    );
    expect(screen.getByText('Boundary caught')).toBeInTheDocument();
    expect(screen.getByText('Controlled render boom')).toBeInTheDocument();
  });
});
