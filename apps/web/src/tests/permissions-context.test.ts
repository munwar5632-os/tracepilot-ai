import { beforeEach, describe, expect, it } from 'vitest';
import {
  formatAuditAction,
  formatResourceType,
  sanitizeAuditMetadata,
} from '@/features/audit/utils/audit-format';
import { ApiError } from '@/lib/api/api-error';
import { getDomainErrorMessage } from '@/lib/api/error-messages';
import { hasPermission, PERMISSIONS } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { pluralize } from '@/lib/utils/format';
import { useContextStore } from '@/stores/context-store';

describe('Phase 3C Permissions, Formatting, Context Store & Query Key Isolation', () => {
  beforeEach(() => {
    localStorage.clear();
    useContextStore.setState({ prefsByUser: {} });
  });

  it('enforces deny-by-default permissions across ADMIN, DEVELOPER, and VIEWER', () => {
    expect(hasPermission('ADMIN', PERMISSIONS.AUDIT_LOG_READ)).toBe(true);
    expect(hasPermission('ADMIN', PERMISSIONS.WORKSPACE_ARCHIVE)).toBe(true);
    expect(hasPermission('ADMIN', PERMISSIONS.MEMBER_REMOVE)).toBe(true);
    expect(hasPermission('ADMIN', PERMISSIONS.PROJECT_ARCHIVE)).toBe(true);

    expect(hasPermission('DEVELOPER', PERMISSIONS.PROJECT_CREATE)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.PROJECT_UPDATE)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.ENVIRONMENT_DELETE)).toBe(true);
    expect(hasPermission('DEVELOPER', PERMISSIONS.AUDIT_LOG_READ)).toBe(false);
    expect(hasPermission('DEVELOPER', PERMISSIONS.WORKSPACE_UPDATE)).toBe(false);
    expect(hasPermission('DEVELOPER', PERMISSIONS.MEMBER_ADD)).toBe(false);
    expect(hasPermission('DEVELOPER', PERMISSIONS.PROJECT_ARCHIVE)).toBe(false);

    expect(hasPermission('VIEWER', PERMISSIONS.WORKSPACE_READ)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.PROJECT_READ)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.MEMBER_READ)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.ENVIRONMENT_READ)).toBe(true);
    expect(hasPermission('VIEWER', PERMISSIONS.PROJECT_CREATE)).toBe(false);
    expect(hasPermission('VIEWER', PERMISSIONS.ENVIRONMENT_CREATE)).toBe(false);
    expect(hasPermission('VIEWER', PERMISSIONS.AUDIT_LOG_READ)).toBe(false);

    expect(hasPermission(null, PERMISSIONS.WORKSPACE_READ)).toBe(false);
    expect(hasPermission(undefined, PERMISSIONS.WORKSPACE_READ)).toBe(false);
  });

  it('formats singular/plural labels cleanly', () => {
    expect(pluralize(0, 'project')).toBe('0 projects');
    expect(pluralize(1, 'project')).toBe('1 project');
    expect(pluralize(2, 'project')).toBe('2 projects');
    expect(pluralize(1, 'environment')).toBe('1 environment');
    expect(pluralize(3, 'environment')).toBe('3 environments');
  });

  it('namespaces context selections per user and resets dependent selections on switch', () => {
    const store = useContextStore.getState();
    store.setSelectedWorkspace('user-a', 'ws-1');
    store.setSelectedProject('user-a', 'proj-1');
    store.setSelectedEnvironment('user-a', 'env-1');

    store.setSelectedWorkspace('user-b', 'ws-2');
    expect(useContextStore.getState().getUserPrefs('user-a')).toEqual({
      workspaceId: 'ws-1',
      projectId: 'proj-1',
      environmentId: 'env-1',
    });
    expect(useContextStore.getState().getUserPrefs('user-b')).toEqual({
      workspaceId: 'ws-2',
      projectId: null,
      environmentId: null,
    });

    // Switching workspace resets project and environment
    useContextStore.getState().setSelectedWorkspace('user-a', 'ws-9');
    expect(useContextStore.getState().getUserPrefs('user-a')).toEqual({
      workspaceId: 'ws-9',
      projectId: null,
      environmentId: null,
    });

    // Switching project resets environment only
    useContextStore.getState().setSelectedProject('user-a', 'proj-2');
    useContextStore.getState().setSelectedEnvironment('user-a', 'env-2');
    useContextStore.getState().setSelectedProject('user-a', 'proj-3');
    expect(useContextStore.getState().getUserPrefs('user-a')).toEqual({
      workspaceId: 'ws-9',
      projectId: 'proj-3',
      environmentId: null,
    });
  });

  it('scopes query keys by userId and workspaceId to prevent cross-account cache leakage', () => {
    expect(queryKeys.workspaces.projectList('u1', 'ws1', { search: 'ai' })).not.toEqual(
      queryKeys.workspaces.projectList('u2', 'ws1', { search: 'ai' }),
    );
    expect(queryKeys.workspaces.members('u1', 'ws1')).not.toEqual(
      queryKeys.workspaces.members('u1', 'ws2'),
    );
  });

  it('formats audit actions and strips sensitive metadata keys', () => {
    expect(formatAuditAction('WORKSPACE_CREATED')).toBe('Workspace created');
    expect(formatAuditAction('MEMBER_ROLE_CHANGED')).toBe('Member role changed');
    expect(formatResourceType('workspace_member')).toBe('Member');

    expect(
      sanitizeAuditMetadata({
        previousRole: 'VIEWER',
        newRole: 'DEVELOPER',
        passwordHash: 'secret',
        accessToken: 'jwt',
      }),
    ).toEqual({
      previousRole: 'VIEWER',
      newRole: 'DEVELOPER',
    });
  });

  it('maps domain conflict error codes to clear user-facing messages', () => {
    expect(
      getDomainErrorMessage(
        new ApiError({ message: 'x', status: 409, code: 'LAST_ADMIN_PROTECTED' }),
      ),
    ).toContain('at least one Admin');
    expect(
      getDomainErrorMessage(
        new ApiError({ message: 'x', status: 409, code: 'LAST_ENVIRONMENT_PROTECTED' }),
      ),
    ).toContain('at least one environment');
    expect(
      getDomainErrorMessage(
        new ApiError({ message: 'x', status: 409, code: 'PROJECT_SLUG_CONFLICT' }),
      ),
    ).toContain('slug already exists');
    expect(
      getDomainErrorMessage(
        new ApiError({ message: 'x', status: 409, code: 'MEMBER_ALREADY_EXISTS' }),
      ),
    ).toContain('already a member');
  });
});
