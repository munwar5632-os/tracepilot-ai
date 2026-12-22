interface PrismaLikeError {
  code?: unknown;
  name?: unknown;
  message?: unknown;
  meta?: {
    target?: unknown;
    constraint?: unknown;
    driverAdapterError?: {
      cause?: {
        constraint?: {
          fields?: unknown;
        };
        originalCode?: unknown;
        originalMessage?: unknown;
      };
    };
  };
}

function collectConstraintTokens(err: PrismaLikeError): string[] {
  const tokens: string[] = [];
  const target = err.meta?.target;
  if (Array.isArray(target)) {
    tokens.push(...target.filter((t): t is string => typeof t === 'string'));
  } else if (typeof target === 'string') {
    tokens.push(target);
  }

  if (typeof err.meta?.constraint === 'string') {
    tokens.push(err.meta.constraint);
  }

  const fields = err.meta?.driverAdapterError?.cause?.constraint?.fields;
  if (Array.isArray(fields)) {
    tokens.push(...fields.filter((t): t is string => typeof t === 'string'));
  }

  if (typeof err.message === 'string') {
    tokens.push(err.message);
  }

  return tokens.map((t) => t.toLowerCase());
}

export function isUniqueConstraintError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  return (err as PrismaLikeError).code === 'P2002';
}

export function isEmailUniqueConflict(err: unknown): boolean {
  if (!isUniqueConstraintError(err)) return false;
  const tokens = collectConstraintTokens(err as PrismaLikeError);
  return tokens.some(
    (token) =>
      token.includes('users_email_normalized_key') ||
      token.includes('users_email_lower_key') ||
      token === 'email_normalized' ||
      token === 'email',
  );
}

export function isWorkspaceSlugConflict(err: unknown): boolean {
  if (!isUniqueConstraintError(err)) return false;
  const tokens = collectConstraintTokens(err as PrismaLikeError);
  return tokens.some((token) => token.includes('workspaces_slug_key') || token === 'slug');
}

export function isProjectSlugConflict(err: unknown): boolean {
  if (!isUniqueConstraintError(err)) return false;
  const tokens = collectConstraintTokens(err as PrismaLikeError);
  return tokens.some((token) => token.includes('projects_workspace_id_slug_key'));
}

export function isEnvironmentSlugConflict(err: unknown): boolean {
  if (!isUniqueConstraintError(err)) return false;
  const tokens = collectConstraintTokens(err as PrismaLikeError);
  return tokens.some((token) => token.includes('environments_project_id_slug_key'));
}

export function isWorkspaceMemberConflict(err: unknown): boolean {
  if (!isUniqueConstraintError(err)) return false;
  const tokens = collectConstraintTokens(err as PrismaLikeError);
  return tokens.some((token) => token.includes('workspace_members_workspace_id_user_id_key'));
}

export function isServiceSlugConflict(err: unknown): boolean {
  if (!isUniqueConstraintError(err)) return false;
  const tokens = collectConstraintTokens(err as PrismaLikeError);
  return tokens.some((token) => token.includes('monitored_services_environment_id_slug_key'));
}

export function isExecutionIdConflict(err: unknown): boolean {
  if (!isUniqueConstraintError(err)) return false;
  const tokens = collectConstraintTokens(err as PrismaLikeError);
  return tokens.some((token) => token.includes('health_checks_execution_id_key'));
}

export function isForeignKeyRestrictError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as PrismaLikeError).code;
  return code === 'P2003';
}

const DB_UNAVAILABLE_CODES = new Set([
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
  'ECONNREFUSED',
  'ENOTFOUND',
  'ETIMEDOUT',
  '57P01',
  '57P03',
  '08000',
  '08001',
  '08006',
]);

export function isDatabaseUnavailableError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const record = err as PrismaLikeError;
  if (typeof record.code === 'string' && DB_UNAVAILABLE_CODES.has(record.code)) {
    return true;
  }
  const origCode = record.meta?.driverAdapterError?.cause?.originalCode;
  if (typeof origCode === 'string' && DB_UNAVAILABLE_CODES.has(origCode)) {
    return true;
  }
  if (typeof record.name === 'string' && record.name === 'PrismaClientInitializationError') {
    return true;
  }
  if (typeof record.message === 'string') {
    const msg = record.message.toLowerCase();
    return (
      msg.includes("can't reach database server") ||
      msg.includes('connection refused') ||
      msg.includes('econnrefused') ||
      msg.includes('connection terminated unexpectedly')
    );
  }
  return false;
}
