import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import NotificationsPage from '@/features/notifications/pages/NotificationsPage';
import { notificationsApi } from '@/features/notifications/api/notifications.api';

describe('NotificationsPage', () => {
  it('renders notifications with severity badges and unread state', async () => {
    vi.spyOn(notificationsApi, 'list').mockResolvedValue({
      success: true,
      data: {
        total: 1,
        unreadCount: 1,
        items: [
          {
            id: 'n1',
            userId: 'u1',
            workspaceId: 'w1',
            projectId: 'p1',
            environmentId: 'e1',
            type: 'INCIDENT_CREATED',
            severity: 'HIGH',
            title: 'Orders API Down',
            message: 'Incident opened for Orders API.',
            linkUrl: '/incidents',
            resourceType: 'INCIDENT',
            resourceId: 'inc-1',
            readAt: null,
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <NotificationsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Orders API Down')).toBeInTheDocument();
    expect(screen.getByText('HIGH')).toBeInTheDocument();
    expect(screen.getByText('Unread')).toBeInTheDocument();
  });
});
