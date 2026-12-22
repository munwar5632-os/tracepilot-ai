import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { LatencyChart } from '@/features/monitoring/components/LatencyChart';
import { LiveConnectionStatus } from '@/features/monitoring/components/LiveConnectionStatus';
import { ServiceStatusBadge } from '@/features/monitoring/components/ServiceStatusBadge';
import { SuccessRateChart } from '@/features/monitoring/components/SuccessRateChart';
import { TimeRangeSelector } from '@/features/monitoring/components/TimeRangeSelector';
import { hasPermission, PERMISSIONS } from '@/lib/permissions/permissions';
import { useUiStore } from '@/stores/ui-store';

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe('Phase 4C Monitoring UI Components, Permissions & Toast Rules', () => {
  it('renders ServiceStatusBadge with honest text labels for all statuses', () => {
    wrap(
      <div>
        <ServiceStatusBadge status="HEALTHY" />
        <ServiceStatusBadge status="DEGRADED" />
        <ServiceStatusBadge status="DOWN" />
        <ServiceStatusBadge status="PAUSED" />
        <ServiceStatusBadge status="UNKNOWN" />
      </div>,
    );
    expect(screen.getByText('Healthy')).toBeInTheDocument();
    expect(screen.getByText('Degraded')).toBeInTheDocument();
    expect(screen.getByText('Down')).toBeInTheDocument();
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(screen.getByText('Unknown')).toBeInTheDocument();
  });

  it('renders accurate LiveConnectionStatus states', () => {
    const { rerender } = wrap(<LiveConnectionStatus state="live" />);
    expect(screen.getByTestId('live-connection-status')).toHaveTextContent('Live');
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <MemoryRouter>
            <LiveConnectionStatus state="reconnecting" />
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId('live-connection-status')).toHaveTextContent('Reconnecting');
  });

  it('shows honest empty chart states when no scheduled observations exist', () => {
    wrap(
      <div>
        <LatencyChart buckets={[]} range="1h" />
        <SuccessRateChart buckets={[]} range="1h" />
        <TimeRangeSelector value="1h" onChange={() => {}} />
      </div>,
    );
    expect(screen.getByText(/No scheduled check latency observations/i)).toBeInTheDocument();
    expect(screen.getByText(/No scheduled check observations/i)).toBeInTheDocument();
  });

  it('enforces monitoring RBAC mirroring backend roles', () => {
    expect(hasPermission('ADMIN', PERMISSIONS.SERVICE_ARCHIVE)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.SERVICE_CREATE)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.SERVICE_ARCHIVE)).toBe(false);
    expect(hasPermission('VIEWER', PERMISSIONS.SERVICE_READ)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.SERVICE_CHECK)).toBe(false);
    expect(hasPermission('VIEWER', PERMISSIONS.SERVICE_CREATE)).toBe(false);
  });

  it('caps simultaneous visible toasts at 2 and deduplicates identical success toasts', () => {
    useUiStore.setState({ toasts: [] });
    const store = useUiStore.getState();
    store.pushToast({ variant: 'success', title: 'Saved', durationMs: 0 });
    store.pushToast({ variant: 'success', title: 'Saved', durationMs: 0 }); // duplicate
    expect(useUiStore.getState().toasts).toHaveLength(1);
    store.pushToast({ variant: 'warning', title: 'Warn 1', durationMs: 0 });
    store.pushToast({ variant: 'error', title: 'Err 2', durationMs: 0 });
    expect(useUiStore.getState().toasts).toHaveLength(2);
  });
});
