const ACTION_LABELS: Record<string, string> = {
  WORKSPACE_CREATED: 'Workspace created',
  WORKSPACE_UPDATED: 'Workspace updated',
  WORKSPACE_ARCHIVED: 'Workspace archived',
  MEMBER_ADDED: 'Member added',
  MEMBER_ROLE_CHANGED: 'Member role changed',
  MEMBER_REMOVED: 'Member removed',
  PROJECT_CREATED: 'Project created',
  PROJECT_UPDATED: 'Project updated',
  PROJECT_ARCHIVED: 'Project archived',
  ENVIRONMENT_CREATED: 'Environment created',
  ENVIRONMENT_UPDATED: 'Environment updated',
  ENVIRONMENT_DELETED: 'Environment deleted',
};

const RESOURCE_LABELS: Record<string, string> = {
  workspace: 'Workspace',
  workspace_member: 'Member',
  project: 'Project',
  environment: 'Environment',
};

export const AUDIT_ACTION_OPTIONS = Object.entries(ACTION_LABELS).map(([value, label]) => ({
  value,
  label,
}));

export const AUDIT_RESOURCE_OPTIONS = Object.entries(RESOURCE_LABELS).map(([value, label]) => ({
  value,
  label,
}));

export function formatAuditAction(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  return action
    .toLowerCase()
    .split('_')
    .map((part) => (part ? `${part[0]!.toUpperCase()}${part.slice(1)}` : part))
    .join(' ');
}

export function formatResourceType(resourceType: string): string {
  return RESOURCE_LABELS[resourceType] ?? resourceType;
}

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'secret',
  'authorization',
  'cookie',
  'apikey',
]);

export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) continue;
    clean[key] = value;
  }
  return Object.keys(clean).length > 0 ? clean : null;
}
