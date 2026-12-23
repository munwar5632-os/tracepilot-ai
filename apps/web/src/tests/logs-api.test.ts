import { describe, expect, it, vi } from 'vitest';
import * as client from '@/lib/api/client';
import { logsApi } from '@/features/logs/api/logs.api';

describe('logsApi.createCredential', () => {
  it('passes a plain object body to apiRequest so JSON is not double-encoded', async () => {
    const spy = vi.spyOn(client, 'apiRequest').mockResolvedValue({
      success: true,
      data: { credential: {} as never, secret: 'tpk_test_redacted' },
    });

    await logsApi.createCredential(
      { workspaceId: 'ws-1', projectId: 'proj-1', environmentId: 'env-1' },
      'svc-1',
      'orders-api-development',
      ['logs:write', 'metrics:write'],
    );

    expect(spy).toHaveBeenCalledTimes(1);
    const passedOptions = spy.mock.calls[0]?.[1];
    expect(typeof passedOptions?.body).toBe('object');
    expect(passedOptions?.body).toEqual({
      name: 'orders-api-development',
      scopes: ['logs:write', 'metrics:write'],
    });
    spy.mockRestore();
  });
});
