import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface UserContextPrefs {
  workspaceId: string | null;
  projectId: string | null;
  environmentId: string | null;
}

interface ContextState {
  prefsByUser: Record<string, UserContextPrefs>;
  setSelectedWorkspace: (userId: string, workspaceId: string | null) => void;
  setSelectedProject: (userId: string, projectId: string | null) => void;
  setSelectedEnvironment: (userId: string, environmentId: string | null) => void;
  clearUserPrefs: (userId: string) => void;
  getUserPrefs: (userId: string | null) => UserContextPrefs;
}

const EMPTY_PREFS: UserContextPrefs = {
  workspaceId: null,
  projectId: null,
  environmentId: null,
};

/**
 * Non-sensitive UI context selection preferences, namespaced per user ID.
 * Stored IDs are ALWAYS revalidated against live authorized backend responses
 * and never trusted for permissions or access control.
 */
export const useContextStore = create<ContextState>()(
  persist(
    (set, get) => ({
      prefsByUser: {},
      setSelectedWorkspace: (userId, workspaceId) =>
        set((state) => {
          const prev = state.prefsByUser[userId] ?? EMPTY_PREFS;
          const changed = prev.workspaceId !== workspaceId;
          return {
            prefsByUser: {
              ...state.prefsByUser,
              [userId]: {
                workspaceId,
                projectId: changed ? null : prev.projectId,
                environmentId: changed ? null : prev.environmentId,
              },
            },
          };
        }),
      setSelectedProject: (userId, projectId) =>
        set((state) => {
          const prev = state.prefsByUser[userId] ?? EMPTY_PREFS;
          const changed = prev.projectId !== projectId;
          return {
            prefsByUser: {
              ...state.prefsByUser,
              [userId]: {
                ...prev,
                projectId,
                environmentId: changed ? null : prev.environmentId,
              },
            },
          };
        }),
      setSelectedEnvironment: (userId, environmentId) =>
        set((state) => {
          const prev = state.prefsByUser[userId] ?? EMPTY_PREFS;
          return {
            prefsByUser: {
              ...state.prefsByUser,
              [userId]: {
                ...prev,
                environmentId,
              },
            },
          };
        }),
      clearUserPrefs: (userId) =>
        set((state) => {
          const next = { ...state.prefsByUser };
          delete next[userId];
          return { prefsByUser: next };
        }),
      getUserPrefs: (userId) => {
        if (!userId) return EMPTY_PREFS;
        return get().prefsByUser[userId] ?? EMPTY_PREFS;
      },
    }),
    {
      name: 'tracepilot-context-prefs',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ prefsByUser: state.prefsByUser }),
    },
  ),
);
