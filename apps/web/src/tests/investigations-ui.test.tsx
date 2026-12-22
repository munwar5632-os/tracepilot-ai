import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AnalysisContent } from '@/features/investigations/InvestigationDetailPage';
import { IncidentInvestigations } from '@/features/investigations/InvestigationControls';
import {
  investigationsApi,
  type Investigation,
  type InvestigationResult,
} from '@/features/investigations/investigations-api';
import { hasPermission, PERMISSIONS } from '@/lib/permissions/permissions';

vi.mock('@/features/investigations/use-investigations', () => ({
  active: (status: string) => ['QUEUED', 'RUNNING'].includes(status),
  investigationKey: (user: string, scope: object) => ['u', user, 'investigations', scope],
  useInvestigationUpdates: () => {},
}));
const scope = { workspaceId: 'w', projectId: 'p', environmentId: 'e' };
const result: InvestigationResult = {
  summary: 'Observed <script>alert(1)</script> in sanitized text.',
  observed_facts: [{ statement: '503 occurred', evidence_ids: ['E001'] }],
  probable_causes: [
    {
      hypothesis: 'Pool timeout',
      reasoning: 'A timed out query was recorded',
      confidence: 'LOW',
      evidence_ids: ['E001'],
    },
  ],
  alternative_explanations: ['Network failure'],
  recommended_checks: [
    {
      action: 'Inspect connection count',
      reason: 'Determine pool utilization',
      priority: 'HIGH',
      evidence_ids: ['E001'],
    },
  ],
  missing_information: ['Active connections'],
  insufficient_evidence: true,
  limitations: ['Limited telemetry'],
};
const row: Investigation = {
  id: 'inv',
  incidentId: 'inc',
  status: 'COMPLETED',
  modelName: 'qwen3:4b',
  createdAt: '2026-12-21T00:00:00Z',
  startedAt: null,
  completedAt: null,
  durationMs: 27069,
  errorCode: null,
  errorMessage: null,
  evidenceFingerprint: 'fingerprint',
  requestedByUserId: 'u',
  provider: 'ollama',
  promptVersion: 'v1.0.0',
  result,
  evidenceSnapshot: {
    incidentId: 'inc',
    title: 'Demo incident',
    severity: 'HIGH',
    status: 'OPEN',
    serviceName: 'Orders API',
    environmentName: 'Demo',
    thresholdValue: 10,
    observedValue: 12,
    unit: 'logs',
    windowStart: null,
    windowEnd: null,
    missingTelemetry: [],
    items: [
      { id: 'E001', type: 'TRIGGER', timestamp: null, source: 'demo', content: 'Error log burst' },
    ],
  },
};
function mount(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}
function history(items: Investigation[]) {
  return vi
    .spyOn(investigationsApi, 'incident')
    .mockResolvedValue({ success: true, data: { items, currentFingerprint: 'fingerprint' } });
}
describe('Phase 8B investigation presentation', () => {
  it('labels documentary guidance and opens the distinct runbook citation', () => {
    const inspect = vi.fn();
    mount(
      <AnalysisContent
        result={{
          ...result,
          recommended_checks: [{ ...result.recommended_checks[0]!, runbook_ids: ['K001'] }],
        }}
        onEvidence={inspect}
      />,
    );
    expect(screen.getByText('Documentation-informed check')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect runbook K001' }));
    expect(inspect).toHaveBeenCalledWith('K001');
    expect(hasPermission('VIEWER', PERMISSIONS.KNOWLEDGE_CREATE)).toBe(false);
    expect(hasPermission('VIEWER', PERMISSIONS.KNOWLEDGE_SEARCH)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.KNOWLEDGE_ARCHIVE)).toBe(false);
  });
  it('links an inline runbook mention only when the saved source exists', () => {
    const inspect = vi.fn();
    mount(
      <AnalysisContent
        result={{
          ...result,
          probable_causes: [{ ...result.probable_causes[0]!, reasoning: 'Compare K001 to K999' }],
        }}
        runbookIds={['K001']}
        onEvidence={inspect}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Inspect runbook K001' }));
    expect(inspect).toHaveBeenCalledWith('K001');
    expect(screen.queryByRole('button', { name: 'Inspect runbook K999' })).toBeNull();
  });
  it('renders validated hypotheses, uncertainty and safe text with interactive citations', () => {
    const inspect = vi.fn();
    const { container } = mount(<AnalysisContent result={result} onEvidence={inspect} />);
    expect(screen.getByText(result.summary)).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText('LOW confidence')).toBeInTheDocument();
    expect(screen.getByText(/Insufficient evidence/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Inspect evidence E001' })[0]!);
    expect(inspect).toHaveBeenCalledWith('E001');
    expect(screen.getByText('Inspect connection count')).toBeInTheDocument();
  });
  it('shows authorized create control and prevents repeated active submission', async () => {
    history([{ ...row, status: 'RUNNING' }]);
    mount(<IncidentInvestigations scope={scope} userId="u" incidentId="inc" canCreate />);
    expect(
      screen.getByText('Loading investigations', { selector: 'span:not(.sr-only)' }),
    ).toBeInTheDocument();
    await screen.findByText('Local AI analysis is running');
    expect(screen.getByRole('button', { name: 'Investigate with AI' })).toBeDisabled();
  });
  it('supports failure and retry with historical results retained', async () => {
    history([{ ...row, id: 'failed', status: 'FAILED', errorCode: 'PROVIDER_TIMEOUT' }, row]);
    const create = vi.spyOn(investigationsApi, 'create').mockResolvedValue({
      success: true,
      data: { investigation: { ...row, status: 'QUEUED' }, deduplicated: false },
    });
    mount(<IncidentInvestigations scope={scope} userId="u" incidentId="inc" canCreate />);
    await screen.findByText('Investigation failed');
    expect(screen.getByText(/exceeded its inference time limit/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View AI analysis' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry AI investigation' }));
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
  });
  it('restricts viewers to completed history and denies creation', async () => {
    history([{ ...row, id: 'active', status: 'RUNNING' }, row]);
    mount(<IncidentInvestigations scope={scope} userId="u" incidentId="inc" canCreate={false} />);
    await screen.findByRole('link', { name: 'View AI analysis' });
    expect(screen.queryByRole('button', { name: 'Investigate with AI' })).toBeNull();
    expect(screen.queryByText('RUNNING')).toBeNull();
    expect(hasPermission('DEVELOPER', PERMISSIONS.AI_INVESTIGATION_CREATE)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.AI_INVESTIGATION_CREATE)).toBe(false);
    expect(hasPermission('VIEWER', PERMISSIONS.AI_INVESTIGATION_READ)).toBe(true);
  });
});
