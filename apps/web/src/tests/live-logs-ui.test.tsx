import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LogDetailDrawer } from '@/features/logs/components/LogDetailDrawer';
import type { LogEntryDto } from '@/features/logs/types/log.types';

describe('Phase 5.1 Live Logs UI Safety & Correlation', () => {
  const untrustedLog: LogEntryDto = {
    id: '00000000-0000-0000-0000-000000000001',
    workspaceId: '00000000-0000-0000-0000-000000000010',
    projectId: '00000000-0000-0000-0000-000000000020',
    environmentId: '00000000-0000-0000-0000-000000000030',
    serviceId: '00000000-0000-0000-0000-000000000040',
    serviceName: 'Orders API',
    eventId: 'evt-xss-1',
    timestamp: '2026-12-20T15:30:00.123Z',
    ingestedAt: '2026-12-20T15:30:00.250Z',
    level: 'ERROR',
    message: '<img src=x onerror="window.__xss=1" /><script>alert(1)</script>',
    source: 'untrusted-client',
    requestId: 'req-corr-99',
    traceId: 'trace-corr-99',
    spanId: null,
    httpMethod: 'POST',
    httpRoute: '/api/orders',
    httpStatusCode: 500,
    durationMs: 412,
    errorType: 'UnhandledException',
    stackTrace: 'Error: <script>bad()</script>',
    metadata: {
      note: '<b>raw html</b>',
      accessToken: '[REDACTED]',
    },
  };

  it('renders untrusted HTML/script log payloads strictly as inert text and triggers correlation callbacks', () => {
    const onReq = vi.fn();
    const onTrace = vi.fn();

    render(
      <LogDetailDrawer
        log={untrustedLog}
        open={true}
        onOpenChange={() => {}}
        onFilterByRequestId={onReq}
        onFilterByTraceId={onTrace}
      />,
    );

    // Must appear as literal text, never parsed DOM elements
    expect(screen.getByText(untrustedLog.message)).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
    expect(screen.getByText(/\[REDACTED\]/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Related by request' }));
    expect(onReq).toHaveBeenCalledWith('req-corr-99');

    fireEvent.click(screen.getByRole('button', { name: 'Related by trace' }));
    expect(onTrace).toHaveBeenCalledWith('trace-corr-99');
  });
});
