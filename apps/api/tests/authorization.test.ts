import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, PERMISSIONS } from '../src/authorization/permissions.js';
import { getPermissionsForRole, hasPermission } from '../src/authorization/role-permissions.js';
import { stripForbiddenAuditKeys } from '../src/modules/audit/audit.service.js';
import { buildCursorPage, decodeCursor, encodeCursor } from '../src/utils/pagination.js';
import { buildEnvironmentSlug, buildProjectSlug } from '../src/utils/slug.js';

describe('RBAC permission matrix (deny-by-default)', () => {
  it('grants ADMIN all implemented permissions', () => {
    for (const perm of ALL_PERMISSIONS) {
      expect(hasPermission('ADMIN', perm)).toBe(true);
    }
    expect(getPermissionsForRole('ADMIN')).toHaveLength(ALL_PERMISSIONS.length);
  });

  it('grants DEVELOPER project/environment write permissions but denies admin actions', () => {
    expect(hasPermission('DEVELOPER', PERMISSIONS.WORKSPACE_READ)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.MEMBER_READ)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.PROJECT_CREATE)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.PROJECT_UPDATE)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.ENVIRONMENT_CREATE)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.ENVIRONMENT_UPDATE)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.ENVIRONMENT_DELETE)).toBe(true);

    expect(hasPermission('DEVELOPER', PERMISSIONS.WORKSPACE_UPDATE)).toBe(false);
    expect(hasPermission('DEVELOPER', PERMISSIONS.WORKSPACE_ARCHIVE)).toBe(false);
    expect(hasPermission('DEVELOPER', PERMISSIONS.MEMBER_ADD)).toBe(false);
    expect(hasPermission('DEVELOPER', PERMISSIONS.MEMBER_UPDATE_ROLE)).toBe(false);
    expect(hasPermission('DEVELOPER', PERMISSIONS.MEMBER_REMOVE)).toBe(false);
    expect(hasPermission('DEVELOPER', PERMISSIONS.PROJECT_ARCHIVE)).toBe(false);
    expect(hasPermission('DEVELOPER', PERMISSIONS.AUDIT_LOG_READ)).toBe(false);
  });

  it('grants VIEWER strictly read-only permissions', () => {
    expect(hasPermission('VIEWER', PERMISSIONS.WORKSPACE_READ)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.MEMBER_READ)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.PROJECT_READ)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.ENVIRONMENT_READ)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.KNOWLEDGE_SEARCH)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.AUDIT_LOG_READ)).toBe(false);
    expect(hasPermission('VIEWER', PERMISSIONS.INGESTION_CREDENTIAL_READ)).toBe(false);

    const viewerAllowedNonReadSuffix = new Set<string>([PERMISSIONS.KNOWLEDGE_SEARCH]);
    for (const perm of ALL_PERMISSIONS) {
      const isDeniedRead =
        perm === PERMISSIONS.AUDIT_LOG_READ || perm === PERMISSIONS.INGESTION_CREDENTIAL_READ;
      if ((!perm.endsWith('_READ') && !viewerAllowedNonReadSuffix.has(perm)) || isDeniedRead) {
        expect(hasPermission('VIEWER', perm)).toBe(false);
      }
    }
  });

  it('denies unknown roles, null roles, and unknown permissions by default', () => {
    expect(hasPermission('SUPERADMIN', PERMISSIONS.WORKSPACE_READ)).toBe(false);
    expect(hasPermission('OWNER', PERMISSIONS.WORKSPACE_READ)).toBe(false);
    expect(hasPermission(null, PERMISSIONS.WORKSPACE_READ)).toBe(false);
    expect(hasPermission(undefined, PERMISSIONS.WORKSPACE_READ)).toBe(false);
    expect(hasPermission('ADMIN', 'NON_EXISTENT_PERMISSION')).toBe(false);
    expect(hasPermission('ADMIN', 'DOCKER_EXEC')).toBe(false);
    expect(hasPermission('ADMIN', '__proto__')).toBe(false);
  });
});

describe('Pagination, slugs, and audit sanitization helpers', () => {
  it('encodes and decodes cursor tokens deterministically', () => {
    const ts = new Date('2026-12-20T05:00:00.000Z');
    const id = '11111111-1111-4111-8111-111111111111';
    const cursor = encodeCursor(ts, id);
    const decoded = decodeCursor(cursor);
    expect(decoded.timestamp.toISOString()).toBe(ts.toISOString());
    expect(decoded.id).toBe(id);

    expect(() => decodeCursor('not-valid-base64-json')).toThrow();
  });

  it('builds cursor pages with accurate hasMore flag', () => {
    const now = new Date('2026-12-20T05:00:00.000Z');
    const rows = [
      { id: '11111111-1111-4111-8111-111111111111', ts: now },
      { id: '22222222-2222-4222-8222-222222222222', ts: now },
      { id: '33333333-3333-4333-8333-333333333333', ts: now },
    ];
    const page = buildCursorPage(rows, 2, (r) => r.ts);
    expect(page.items).toHaveLength(2);
    expect(page.pagination.hasMore).toBe(true);
    expect(page.pagination.nextCursor).toBeTruthy();
  });

  it('generates valid kebab-case project and environment slugs', () => {
    expect(buildProjectSlug('AI Support Desk!')).toBe('ai-support-desk');
    expect(buildProjectSlug('AI Support Desk!', 1)).toMatch(/^ai-support-desk-[0-9a-f]+$/);
    expect(buildEnvironmentSlug('Staging (EU-West)')).toBe('staging-eu-west');
  });

  it('strips forbidden sensitive keys from audit metadata output', () => {
    const cleaned = stripForbiddenAuditKeys({
      slug: 'demo',
      password: 'secret',
      token: 'raw',
      passwordHash: 'hash',
      role: 'ADMIN',
    });
    expect(cleaned).toEqual({ slug: 'demo', role: 'ADMIN' });
  });
});
