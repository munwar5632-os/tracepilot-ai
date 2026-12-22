import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo } from 'react';
import { useMatch } from 'react-router-dom';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { environmentsApi } from '@/features/environments/api/environments.api';
import { projectsApi } from '@/features/projects/api/projects.api';
import { workspacesApi } from '@/features/workspaces/api/workspaces.api';
import { hasPermission, type Permission } from '@/lib/permissions/permissions';
import { queryKeys } from '@/lib/query/query-client';
import { useContextStore } from '@/stores/context-store';
import type { EnvironmentDto, ProjectDto, WorkspaceDto } from '@/types/domain';

const EMPTY_LIST: never[] = [];

/**
 * Resolves the authoritative workspace, project, and environment context:
 * 1. Route URL parameters take precedence over stored preferences.
 * 2. Stored preferences (namespaced by user ID) are ALWAYS revalidated against live API lists.
 * 3. Falls back to the first accessible workspace / project / environment automatically.
 */
export function useWorkspaceContext() {
  const queryClient = useQueryClient();
  const { user, isVerified } = useAuth();
  const userId = user?.id ?? null;

  const projectMatch = useMatch('/workspaces/:workspaceId/projects/:projectId');
  const workspaceMatch = useMatch('/workspaces/:workspaceId/*');
  const workspaceExactMatch = useMatch('/workspaces/:workspaceId');

  const routeWorkspaceId =
    projectMatch?.params.workspaceId ??
    workspaceMatch?.params.workspaceId ??
    workspaceExactMatch?.params.workspaceId ??
    null;
  const routeProjectId = projectMatch?.params.projectId ?? null;

  const prefs = useContextStore((s) => (userId ? s.prefsByUser[userId] : undefined));
  const setSelectedWorkspace = useContextStore((s) => s.setSelectedWorkspace);
  const setSelectedProject = useContextStore((s) => s.setSelectedProject);
  const setSelectedEnvironment = useContextStore((s) => s.setSelectedEnvironment);

  const workspacesQuery = useQuery({
    queryKey: userId ? queryKeys.workspaces.list(userId, { limit: 100 }) : ['workspaces', 'anon'],
    queryFn: ({ signal }) => workspacesApi.list({ limit: 100, signal }).then((res) => res.data),
    enabled: Boolean(userId && isVerified),
  });

  const workspaces: WorkspaceDto[] = workspacesQuery.data ?? EMPTY_LIST;

  const activeWorkspace = useMemo<WorkspaceDto | null>(() => {
    if (workspaces.length === 0) return null;
    if (routeWorkspaceId) {
      return workspaces.find((w) => w.id === routeWorkspaceId) ?? null;
    }
    if (prefs?.workspaceId) {
      const stored = workspaces.find((w) => w.id === prefs.workspaceId);
      if (stored) return stored;
    }
    return workspaces[0] ?? null;
  }, [workspaces, routeWorkspaceId, prefs?.workspaceId]);

  const activeWorkspaceId = activeWorkspace?.id ?? null;

  // Keep user-namespaced stored preference aligned with the validated workspace selection.
  useEffect(() => {
    if (!userId || !workspacesQuery.isSuccess) return;
    if (routeWorkspaceId && !activeWorkspace) return; // Don't overwrite stored pref on invalid/404 URL
    if ((prefs?.workspaceId ?? null) !== activeWorkspaceId) {
      setSelectedWorkspace(userId, activeWorkspaceId);
    }
  }, [
    userId,
    workspacesQuery.isSuccess,
    routeWorkspaceId,
    activeWorkspace,
    activeWorkspaceId,
    prefs?.workspaceId,
    setSelectedWorkspace,
  ]);

  const projectsQuery = useQuery({
    queryKey:
      userId && activeWorkspaceId
        ? queryKeys.workspaces.projectList(userId, activeWorkspaceId, { limit: 100 })
        : ['projects', 'none'],
    queryFn: ({ signal }) =>
      projectsApi.list(activeWorkspaceId!, { limit: 100, signal }).then((res) => res.data),
    enabled: Boolean(userId && isVerified && activeWorkspaceId),
  });

  const projects: ProjectDto[] = projectsQuery.data ?? EMPTY_LIST;

  const activeProject = useMemo<ProjectDto | null>(() => {
    if (!activeWorkspaceId || projects.length === 0) return null;
    if (routeProjectId) {
      return projects.find((p) => p.id === routeProjectId) ?? null;
    }
    if (prefs?.projectId) {
      const stored = projects.find((p) => p.id === prefs.projectId);
      if (stored) return stored;
    }
    return projects[0] ?? null;
  }, [activeWorkspaceId, projects, routeProjectId, prefs?.projectId]);

  const activeProjectId = activeProject?.id ?? null;

  useEffect(() => {
    if (!userId || !activeWorkspaceId || !projectsQuery.isSuccess) return;
    if (routeProjectId && !activeProject) return;
    if ((prefs?.projectId ?? null) !== activeProjectId) {
      setSelectedProject(userId, activeProjectId);
    }
  }, [
    userId,
    activeWorkspaceId,
    projectsQuery.isSuccess,
    routeProjectId,
    activeProject,
    activeProjectId,
    prefs?.projectId,
    setSelectedProject,
  ]);

  const environmentsQuery = useQuery({
    queryKey:
      userId && activeWorkspaceId && activeProjectId
        ? queryKeys.workspaces.environmentList(userId, activeWorkspaceId, activeProjectId, {
            limit: 100,
          })
        : ['environments', 'none'],
    queryFn: ({ signal }) =>
      environmentsApi
        .list(activeWorkspaceId!, activeProjectId!, { limit: 100, signal })
        .then((res) => res.data),
    enabled: Boolean(userId && isVerified && activeWorkspaceId && activeProjectId),
  });

  const environments: EnvironmentDto[] = environmentsQuery.data ?? EMPTY_LIST;

  const activeEnvironment = useMemo<EnvironmentDto | null>(() => {
    if (!activeProjectId || environments.length === 0) return null;
    if (prefs?.environmentId) {
      const stored = environments.find((e) => e.id === prefs.environmentId);
      if (stored) return stored;
    }
    return environments.find((e) => e.type === 'DEVELOPMENT') ?? environments[0] ?? null;
  }, [activeProjectId, environments, prefs?.environmentId]);

  const activeEnvironmentId = activeEnvironment?.id ?? null;

  useEffect(() => {
    if (!userId || !activeProjectId || !environmentsQuery.isSuccess) return;
    if ((prefs?.environmentId ?? null) !== activeEnvironmentId) {
      setSelectedEnvironment(userId, activeEnvironmentId);
    }
  }, [
    userId,
    activeProjectId,
    environmentsQuery.isSuccess,
    activeEnvironmentId,
    prefs?.environmentId,
    setSelectedEnvironment,
  ]);

  const selectWorkspace = useCallback(
    (workspaceId: string | null) => {
      if (!userId) return;
      if (activeWorkspaceId && activeWorkspaceId !== workspaceId) {
        void queryClient.cancelQueries({
          queryKey: queryKeys.workspaces.projects(userId, activeWorkspaceId),
        });
      }
      setSelectedWorkspace(userId, workspaceId);
    },
    [userId, activeWorkspaceId, queryClient, setSelectedWorkspace],
  );

  const selectProject = useCallback(
    (projectId: string | null) => {
      if (!userId) return;
      if (activeWorkspaceId && activeProjectId && activeProjectId !== projectId) {
        void queryClient.cancelQueries({
          queryKey: queryKeys.workspaces.environments(userId, activeWorkspaceId, activeProjectId),
        });
      }
      setSelectedProject(userId, projectId);
    },
    [userId, activeWorkspaceId, activeProjectId, queryClient, setSelectedProject],
  );

  const selectEnvironment = useCallback(
    (environmentId: string | null) => {
      if (!userId) return;
      setSelectedEnvironment(userId, environmentId);
    },
    [userId, setSelectedEnvironment],
  );

  const can = useCallback(
    (permission: Permission) => hasPermission(activeWorkspace?.role, permission),
    [activeWorkspace?.role],
  );

  return {
    userId,
    workspaces,
    workspacesQuery,
    activeWorkspace,
    activeWorkspaceId,
    activeRole: activeWorkspace?.role ?? null,
    projects,
    projectsQuery,
    activeProject,
    activeProjectId,
    environments,
    environmentsQuery,
    activeEnvironment,
    activeEnvironmentId,
    selectWorkspace,
    selectProject,
    selectEnvironment,
    can,
  };
}
