import { QueryClient } from '@tanstack/react-query';

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        staleTime: 15_000,
        retry: 0,
      },
    },
  });
}

/**
 * Centralized query key factory scoped by authenticated user ID and workspace ID.
 * Including userId prevents cross-account cache leakage; logout calls queryClient.clear().
 */
export const queryKeys = {
  systemReadiness: ['system-readiness'] as const,
  auth: {
    me: ['auth', 'me'] as const,
    sessions: ['auth', 'sessions'] as const,
  },
  workspaces: {
    root: (userId: string) => ['u', userId, 'workspaces'] as const,
    list: (userId: string, filters: Record<string, unknown> = {}) =>
      ['u', userId, 'workspaces', 'list', filters] as const,
    detail: (userId: string, workspaceId: string) =>
      ['u', userId, 'workspaces', workspaceId, 'detail'] as const,
    projects: (userId: string, workspaceId: string) =>
      ['u', userId, 'workspaces', workspaceId, 'projects'] as const,
    projectList: (userId: string, workspaceId: string, filters: Record<string, unknown> = {}) =>
      ['u', userId, 'workspaces', workspaceId, 'projects', 'list', filters] as const,
    project: (userId: string, workspaceId: string, projectId: string) =>
      ['u', userId, 'workspaces', workspaceId, 'projects', projectId, 'detail'] as const,
    environments: (userId: string, workspaceId: string, projectId: string) =>
      ['u', userId, 'workspaces', workspaceId, 'projects', projectId, 'environments'] as const,
    environmentList: (
      userId: string,
      workspaceId: string,
      projectId: string,
      filters: Record<string, unknown> = {},
    ) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        'list',
        filters,
      ] as const,
    members: (userId: string, workspaceId: string) =>
      ['u', userId, 'workspaces', workspaceId, 'members'] as const,
    memberList: (userId: string, workspaceId: string, filters: Record<string, unknown> = {}) =>
      ['u', userId, 'workspaces', workspaceId, 'members', 'list', filters] as const,
    auditLogs: (userId: string, workspaceId: string) =>
      ['u', userId, 'workspaces', workspaceId, 'audit-logs'] as const,
    auditLogList: (userId: string, workspaceId: string, filters: Record<string, unknown> = {}) =>
      ['u', userId, 'workspaces', workspaceId, 'audit-logs', 'list', filters] as const,
    monitoring: (userId: string, workspaceId: string, projectId: string, environmentId: string) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
        'monitoring',
      ] as const,
    monitoringOverview: (
      userId: string,
      workspaceId: string,
      projectId: string,
      environmentId: string,
      range: string,
    ) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
        'monitoring',
        'overview',
        range,
      ] as const,
    monitoringTimeSeries: (
      userId: string,
      workspaceId: string,
      projectId: string,
      environmentId: string,
      range: string,
      bucket?: string,
    ) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
        'monitoring',
        'timeseries',
        range,
        bucket ?? 'auto',
      ] as const,
    approvedTargets: (
      userId: string,
      workspaceId: string,
      projectId: string,
      environmentId: string,
    ) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
        'monitoring',
        'approved-targets',
      ] as const,
    services: (userId: string, workspaceId: string, projectId: string, environmentId: string) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
        'services',
      ] as const,
    serviceList: (
      userId: string,
      workspaceId: string,
      projectId: string,
      environmentId: string,
      filters: Record<string, unknown> = {},
    ) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
        'services',
        'list',
        filters,
      ] as const,
    serviceDetail: (
      userId: string,
      workspaceId: string,
      projectId: string,
      environmentId: string,
      serviceId: string,
    ) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
        'services',
        serviceId,
        'detail',
      ] as const,
    serviceStats: (
      userId: string,
      workspaceId: string,
      projectId: string,
      environmentId: string,
      serviceId: string,
      range: string,
    ) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
        'services',
        serviceId,
        'statistics',
        range,
      ] as const,
    serviceTimeSeries: (
      userId: string,
      workspaceId: string,
      projectId: string,
      environmentId: string,
      serviceId: string,
      range: string,
      bucket?: string,
    ) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
        'services',
        serviceId,
        'timeseries',
        range,
        bucket ?? 'auto',
      ] as const,
    serviceChecks: (
      userId: string,
      workspaceId: string,
      projectId: string,
      environmentId: string,
      serviceId: string,
      filters: Record<string, unknown> = {},
    ) =>
      [
        'u',
        userId,
        'workspaces',
        workspaceId,
        'projects',
        projectId,
        'environments',
        environmentId,
        'services',
        serviceId,
        'checks',
        filters,
      ] as const,
  },
};
