import crypto from 'node:crypto';

const MAX_SLUG_LENGTH = 80;

/**
 * Produces a lowercase kebab-case base slug matching the database CHECK constraint
 * `^[a-z0-9]+(?:-[a-z0-9]+)*$`. Falls back to `workspace` for non-ASCII inputs.
 */
export function toWorkspaceSlugBase(fullName: string): string {
  const ascii = fullName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const base = ascii.length > 0 ? ascii : 'workspace';
  const trimmed = base.slice(0, 56).replace(/-+$/g, '');
  return `${trimmed || 'workspace'}-workspace`;
}

/**
 * Generates a unique candidate workspace slug with a cryptographic random suffix.
 * Increasing attempt numbers lengthen the random suffix for collision resistance.
 */
export function buildWorkspaceSlugCandidate(fullName: string, attempt = 0): string {
  const base = toWorkspaceSlugBase(fullName);
  const byteLength = attempt === 0 ? 4 : Math.min(8, 4 + attempt);
  const suffix = crypto.randomBytes(byteLength).toString('hex');
  const maxBaseLength = MAX_SLUG_LENGTH - suffix.length - 1;
  const safeBase = base.slice(0, maxBaseLength).replace(/-+$/g, '') || 'workspace';
  return `${safeBase}-${suffix}`;
}

/**
 * Produces a deterministic kebab-case slug matching `^[a-z0-9]+(?:-[a-z0-9]+)*$`.
 */
export function toKebabSlug(name: string, fallback: string, maxLength: number): string {
  const ascii = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const base = ascii.length > 0 ? ascii : fallback;
  return base.slice(0, maxLength).replace(/-+$/g, '') || fallback;
}

export function buildProjectSlug(name: string, attempt = 0): string {
  const base = toKebabSlug(name, 'project', 80);
  if (attempt === 0) return base;
  const suffix = crypto.randomBytes(Math.min(6, 2 + attempt)).toString('hex');
  const maxBaseLength = 80 - suffix.length - 1;
  return `${base.slice(0, maxBaseLength).replace(/-+$/g, '') || 'project'}-${suffix}`;
}

export function buildEnvironmentSlug(name: string, maxLength = 60): string {
  return toKebabSlug(name, 'environment', maxLength);
}
