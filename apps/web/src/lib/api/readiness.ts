import type { ReadinessResponse } from '@tracepilot/shared-types';
import { readinessResponseSchema } from '@tracepilot/validation';
import { webEnv } from '@/lib/env';

export interface ReadinessFetchResult {
  httpStatus: number;
  data: ReadinessResponse;
  fetchedAt: string;
}

/**
 * Fetches real readiness status from apps/api `/readyz`.
 * Parses structured JSON on both HTTP 200 (ready) and HTTP 503 (dependency degraded/down).
 */
export async function fetchReadiness(): Promise<ReadinessFetchResult> {
  const response = await fetch(`${webEnv.apiUrl}/readyz`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  const raw: unknown = await response.json();
  const parsed = readinessResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid readiness response payload (HTTP ${response.status})`);
  }

  return {
    httpStatus: response.status,
    data: parsed.data,
    fetchedAt: new Date().toISOString(),
  };
}
