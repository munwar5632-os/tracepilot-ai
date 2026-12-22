export type IncidentStatusValue = 'OPEN' | 'ACKNOWLEDGED' | 'INVESTIGATING' | 'RESOLVED';

/**
 * Explicit permitted incident state transitions.
 * Any transition not listed here is strictly rejected with 409 INVALID_STATE_TRANSITION.
 */
export const ALLOWED_INCIDENT_TRANSITIONS: Readonly<
  Record<IncidentStatusValue, readonly IncidentStatusValue[]>
> = Object.freeze({
  OPEN: Object.freeze<IncidentStatusValue[]>(['ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED']),
  ACKNOWLEDGED: Object.freeze<IncidentStatusValue[]>(['INVESTIGATING', 'RESOLVED', 'OPEN']),
  INVESTIGATING: Object.freeze<IncidentStatusValue[]>(['RESOLVED', 'ACKNOWLEDGED']),
  RESOLVED: Object.freeze<IncidentStatusValue[]>(['OPEN']), // Reopen
});

export function canTransitionIncidentStatus(
  from: IncidentStatusValue,
  to: IncidentStatusValue,
): boolean {
  const allowed = ALLOWED_INCIDENT_TRANSITIONS[from];
  return allowed ? allowed.includes(to) : false;
}

export function getAllowedNextStatuses(from: IncidentStatusValue): readonly IncidentStatusValue[] {
  return ALLOWED_INCIDENT_TRANSITIONS[from] ?? [];
}
