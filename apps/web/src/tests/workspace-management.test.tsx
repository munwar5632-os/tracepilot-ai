import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { AppRouter } from '@/app/router/AppRouter';
import { useAuthStore } from '@/features/auth/store/auth.store';
import { useContextStore } from '@/stores/context-store';
import { useUiStore } from '@/stores/ui-store';
import type { WorkspaceRole } from '@/types/domain';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const WS_ID = '22222222-2222-4222-8222-222222222222';
const PROJ_ID = '33333333-3333-4333-8333-333333333333';
const ENV_DEV_ID = '44444444-4444-4444-8444-444444444444';
const MEMBER_ID = '55555555-5555-4555-8555-555555555555';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderAt(path: string) {
  return render(
    <AppProviders>
      <MemoryRouter initialEntries={[path]}>
        <AppRouter />
      </MemoryRouter>
    </AppProviders>,
  );
}

function setupMockBackend(role: WorkspaceRole, options: { projectCount?: number } = {}) {
  const calls: string[] = [];
  const projectCount = options.projectCount ?? 1;
  const workspace = {
    id: WS_ID,
    name: 'Acme Engineering',
    slug: 'acme-engineering',
    role,
    projectCount,
    memberCount: 2,
    createdAt: '2026-12-20T05:00:00.000Z',
    updatedAt: '2026-12-20T05:00:00.000Z',
    archivedAt: null,
  };
  const workspacesList = [workspace];
  const project = {
    id: PROJ_ID,
    workspaceId: WS_ID,
    name: 'AI Support Desk',
    slug: 'ai-support-desk',
    description: 'Customer support platform',
    createdById: USER_ID,
    environmentCount: 1,
    createdAt: '2026-12-20T05:10:00.000Z',
    updatedAt: '2026-12-20T05:15:00.000Z',
  };
  const devEnv = {
    id: ENV_DEV_ID,
    workspaceId: WS_ID,
    projectId: PROJ_ID,
    name: 'Development',
    slug: 'development',
    type: 'DEVELOPMENT',
    createdAt: '2026-12-20T05:10:00.000Z',
    updatedAt: '2026-12-20T05:10:00.000Z',
  };

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push(`${method} ${url}`);

    if (url.includes('/api/v1/auth/sessions') && method === 'GET') {
      return jsonResponse({ success: true, data: { sessions: [] } });
    }
    if (url.endsWith(`/api/v1/workspaces/${WS_ID}`) && method === 'GET') {
      return jsonResponse({ success: true, data: { workspace } });
    }
    if (
      url.endsWith('/api/v1/workspaces/88888888-8888-4888-8888-888888888888') &&
      method === 'GET'
    ) {
      const created = workspacesList.find((w) => w.id === '88888888-8888-4888-8888-888888888888');
      return jsonResponse({ success: true, data: { workspace: created ?? workspace } });
    }
    if (url.includes(`/api/v1/workspaces/${WS_ID}/projects/${PROJ_ID}/environments`)) {
      if (method === 'GET') {
        return jsonResponse({
          success: true,
          data: [devEnv],
          pagination: { mode: 'cursor', nextCursor: null, hasMore: false, limit: 100 },
        });
      }
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { name: string; type: string };
        return jsonResponse(
          {
            success: true,
            data: {
              environment: {
                ...devEnv,
                id: '66666666-6666-4666-8666-666666666666',
                name: body.name,
                slug: body.name.toLowerCase(),
                type: body.type,
              },
            },
          },
          201,
        );
      }
    }
    if (url.includes(`/api/v1/workspaces/${WS_ID}/projects/${PROJ_ID}`) && method === 'GET') {
      return jsonResponse({ success: true, data: { project } });
    }
    if (url.includes(`/api/v1/workspaces/${WS_ID}/projects`) && method === 'GET') {
      return jsonResponse({
        success: true,
        data: projectCount > 0 ? [project] : [],
        pagination: { mode: 'cursor', nextCursor: null, hasMore: false, limit: 20 },
      });
    }
    if (url.includes(`/api/v1/workspaces/${WS_ID}/members`)) {
      if (method === 'GET') {
        return jsonResponse({
          success: true,
          data: [
            {
              id: MEMBER_ID,
              workspaceId: WS_ID,
              userId: USER_ID,
              role,
              fullName: 'Jordan Patel',
              email: 'jordan@example.com',
              joinedAt: '2026-12-20T05:00:00.000Z',
              updatedAt: '2026-12-20T05:00:00.000Z',
            },
          ],
          pagination: { mode: 'cursor', nextCursor: null, hasMore: false, limit: 20 },
        });
      }
      if (method === 'DELETE') {
        return jsonResponse(
          {
            success: false,
            error: {
              code: 'LAST_ADMIN_PROTECTED',
              message: 'Cannot remove last admin.',
            },
          },
          409,
        );
      }
    }
    if (url.includes(`/api/v1/workspaces/${WS_ID}/audit-logs`) && method === 'GET') {
      return jsonResponse({
        success: true,
        data: [
          {
            id: '77777777-7777-4777-8777-777777777777',
            workspaceId: WS_ID,
            action: 'PROJECT_CREATED',
            resourceType: 'project',
            resourceId: PROJ_ID,
            correlationId: 'req-abc-123',
            metadata: { slug: 'ai-support-desk' },
            createdAt: '2026-12-20T05:10:00.000Z',
            actor: { id: USER_ID, fullName: 'Jordan Patel', email: 'jordan@example.com' },
          },
        ],
        pagination: { mode: 'cursor', nextCursor: null, hasMore: false, limit: 20 },
      });
    }
    if (url.includes('/api/v1/workspaces') && method === 'GET') {
      return jsonResponse({
        success: true,
        data: workspacesList,
        pagination: { mode: 'cursor', nextCursor: null, hasMore: false, limit: 50 },
      });
    }
    if (url.includes('/api/v1/workspaces') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { name: string };
      const created = {
        ...workspace,
        id: '88888888-8888-4888-8888-888888888888',
        name: body.name,
        slug: 'new-ws',
        projectCount: 0,
        memberCount: 1,
      };
      workspacesList.push(created);
      return jsonResponse({ success: true, data: { workspace: created } }, 201);
    }

    return jsonResponse({ success: true, data: {} });
  });

  return calls;
}

describe('Phase 3C Workspace, Project, Environment, Member & Audit UI', () => {
  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState({
      theme: 'dark',
      sidebarCollapsed: false,
      mobileNavOpen: false,
      commandPaletteOpen: false,
      toasts: [],
    });
    useContextStore.setState({ prefsByUser: {} });
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'test-token',
      user: {
        id: USER_ID,
        fullName: 'Jordan Patel',
        email: 'jordan@example.com',
        emailVerified: true,
      },
      pendingEmail: null,
      errorMessage: null,
      sessionEpoch: 0,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('auto-selects accessible workspace, rejects stale stored id, shows pluralized counts and admin activity', async () => {
    useContextStore.getState().setSelectedWorkspace(USER_ID, 'stale-workspace-id');
    const calls = setupMockBackend('ADMIN', { projectCount: 1 });
    renderAt('/');

    expect(await screen.findByText('Welcome back, Jordan')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'AI Support Desk' })).toBeInTheDocument();
    expect(screen.getByText('1 environment')).toBeInTheDocument();
    expect(await screen.findByText('Project created')).toBeInTheDocument();
    expect(useContextStore.getState().getUserPrefs(USER_ID).workspaceId).toBe(WS_ID);
    expect(calls.some((c) => c.includes('/audit-logs'))).toBe(true);
  });

  it('hides admin actions and does NOT fetch audit logs for VIEWER users', async () => {
    const calls = setupMockBackend('VIEWER', { projectCount: 0 });
    renderAt('/');

    expect(await screen.findByText('Welcome back, Jordan')).toBeInTheDocument();
    expect(await screen.findByText('Create your first project')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create project' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Audit Logs' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.includes('/audit-logs'))).toBe(false);

    cleanup();
    renderAt(`/workspaces/${WS_ID}/audit-logs`);
    expect(
      await screen.findByText('Admin access required', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.includes('/audit-logs'))).toBe(false);
  });

  it('creates a new workspace from the Workspaces page dialog', async () => {
    const user = userEvent.setup();
    setupMockBackend('ADMIN');
    renderAt('/workspaces');

    expect(await screen.findByRole('heading', { name: 'Acme Engineering' })).toBeInTheDocument();
    expect(screen.getByText('1 project')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create workspace' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Workspace name'), 'Platform Ops');
    await user.click(within(dialog).getByRole('button', { name: 'Create workspace' }));

    await waitFor(() => {
      expect(useContextStore.getState().getUserPrefs(USER_ID).workspaceId).toBe(
        '88888888-8888-4888-8888-888888888888',
      );
    });
  });

  it('disables deletion on the last remaining environment and supports adding a new environment', async () => {
    const user = userEvent.setup();
    setupMockBackend('ADMIN');
    renderAt(`/workspaces/${WS_ID}/projects/${PROJ_ID}`);

    expect(await screen.findByRole('heading', { name: 'AI Support Desk' })).toBeInTheDocument();
    const deleteBtn = await screen.findByRole('button', { name: 'Delete Development' });
    expect(deleteBtn).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Add environment' }));
    await user.type(await screen.findByLabelText('Environment name'), 'Staging');
    await user.click(screen.getByRole('button', { name: 'Create environment' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('displays readable LAST_ADMIN_PROTECTED message when removing the last admin', async () => {
    const user = userEvent.setup();
    setupMockBackend('ADMIN');
    renderAt(`/workspaces/${WS_ID}/members`);

    const table = await screen.findByRole('table');
    expect(within(table).getByText('Jordan Patel')).toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: 'Actions for Jordan Patel' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove member' }));
    await user.click(await screen.findByRole('button', { name: 'Remove member' }));

    expect(await screen.findByText(/must keep at least one Admin/i)).toBeInTheDocument();
  });

  it('shows human-friendly security guidance without JWT/HttpOnly jargon', async () => {
    setupMockBackend('ADMIN');
    renderAt('/settings/security');

    expect(await screen.findByRole('heading', { name: 'Security & Sessions' })).toBeInTheDocument();
    expect(screen.getByText(/Review devices signed in to your account/i)).toBeInTheDocument();
    expect(screen.queryByText(/HttpOnly/i)).not.toBeInTheDocument();
  });

  it('supports opening audit log event detail drawer for ADMIN', async () => {
    const user = userEvent.setup();
    setupMockBackend('ADMIN');
    renderAt(`/workspaces/${WS_ID}/audit-logs`);

    expect(await screen.findByText('Project created')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View' }));
    expect(await screen.findByText('req-abc-123')).toBeInTheDocument();
  });
});
