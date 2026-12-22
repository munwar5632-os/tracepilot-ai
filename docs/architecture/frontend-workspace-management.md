# Frontend Workspace, Project, Environment, Member & Audit Architecture (Phase 3C)

This document describes TracePilot AI's multi-workspace developer console architecture inside `apps/web`: context selection lifecycles, deny-by-default frontend permissions, user- and workspace-scoped TanStack Query cache isolation, mutation invalidation rules, domain error handling, testing, and visual verification.

---

## 1. Context Selection Lifecycle (Workspace → Project → Environment)

Resolved centrally by [useWorkspaceContext.ts](../../apps/web/src/features/workspaces/hooks/useWorkspaceContext.ts) and persisted non-sensitively (IDs only, namespaced per `userId`) in [context-store.ts](../../apps/web/src/stores/context-store.ts) under `tracepilot-context-prefs`.

```mermaid
flowchart TD
    A["Authenticated & Verified User"] --> B["GET /api/v1/workspaces?limit=100"]
    B --> C{"Zero workspaces?"}
    C -- Yes --> D["Empty onboarding: Create workspace"]
    C -- No --> E{"URL has :workspaceId?"}
    E -- Yes --> F["Use matching workspace from live list (else null / 404)"]
    E -- No --> G{"Stored pref exists in live list?"}
    G -- Yes --> H["Restore stored workspace"]
    G -- No --> I["Select first accessible workspace"]
    F --> J["Fetch workspace projects"]
    H --> J
    I --> J
    J --> K{"Project switched or workspace changed?"}
    K -- Yes --> L["Cancel stale queries & reset dependent IDs"]
    L --> M["Fetch project environments & select Development/first"]
    K -- No --> M
```

### Security Rules
- Stored `workspaceId`, `projectId`, and `environmentId` values are **hints only** — always revalidated against live authorized API responses.
- Workspace roles are **never** stored in `localStorage` or JWTs; permissions derive strictly from the server-returned `workspace.role`.
- Switching workspaces immediately cancels in-flight queries for the previous workspace and clears invalid `projectId` and `environmentId` selections.

---

## 2. Permission-Aware Interface (Mirrors Backend RBAC)

Defined in [permissions.ts](../../apps/web/src/lib/permissions/permissions.ts) (16 permissions, deny-by-default):

| Role | Granted Capabilities | Hidden / Restricted UI |
| --- | --- | --- |
| **ADMIN** | All 16 permissions: workspace settings/archive, member add/role/remove, project CRUD/archive, environment CRUD, audit log read | None |
| **DEVELOPER** | Workspace read, member read, project read/create/update, environment read/create/update/delete | Workspace settings, archive actions, member mutations, Audit Logs nav/route/fetch |
| **VIEWER** | Workspace read, member read, project read, environment read | All create/edit/delete/archive controls, Audit Logs nav/route/fetch |

- The frontend hides unauthorized buttons and suppresses admin-only network requests (e.g., `/audit-logs` is never fetched for `DEVELOPER` or `VIEWER`).
- The backend API remains the sole security authority; `403`, `404`, and `409` responses never trigger automatic access-token refreshes.

---

## 3. Query Key Architecture & Cache Isolation

Defined in [query-client.ts](../../apps/web/src/lib/query/query-client.ts). Every authenticated workspace key starts with `['u', userId, 'workspaces', ...]`:

| Entity | Query Key Pattern |
| --- | --- |
| Workspaces list | `['u', userId, 'workspaces', 'list', filters]` |
| Workspace detail | `['u', userId, 'workspaces', workspaceId, 'detail']` |
| Projects list | `['u', userId, 'workspaces', workspaceId, 'projects', 'list', filters]` |
| Project detail | `['u', userId, 'workspaces', workspaceId, 'projects', projectId, 'detail']` |
| Environments list | `['u', userId, 'workspaces', workspaceId, 'projects', projectId, 'environments', 'list', filters]` |
| Members list | `['u', userId, 'workspaces', workspaceId, 'members', 'list', filters]` |
| Audit logs list | `['u', userId, 'workspaces', workspaceId, 'audit-logs', 'list', filters]` |

```mermaid
flowchart LR
    M["Mutation succeeds"] --> I{"Scope"}
    I -- "Workspace create/rename" --> W["Invalidate workspaces.root(userId)"]
    I -- "Workspace archive" --> WA["Remove workspace subtree + select next workspace"]
    I -- "Project create/archive" --> P["Invalidate projects(userId, wsId), detail & list"]
    I -- "Environment CRUD" --> E["Invalidate environments + parent project + projects"]
    I -- "Member add/role/remove" --> MB["Invalidate members + workspace detail"]
    I -- "Logout / Account switch" --> C["queryClient.clear() + broadcastAuthEvent"]
```

- **No private workspace data** is persisted in `localStorage`, `sessionStorage`, or `IndexedDB`.
- **No broad global invalidation** on unrelated mutations.
- **No blind replay** of non-idempotent mutations after token refresh.

---

## 4. Domain Error Handling

[error-messages.ts](../../apps/web/src/lib/api/error-messages.ts) maps backend codes to clear user-facing guidance:

- `LAST_ADMIN_PROTECTED` (`409`) → *"Every workspace must keep at least one Admin. Assign another Admin before making this change."*
- `LAST_ENVIRONMENT_PROTECTED` (`409`) → *"A project must keep at least one environment. Add another environment before deleting this one."*
- `PROJECT_SLUG_CONFLICT` (`409`) → *"A project with that slug already exists in this workspace. Choose a different slug."*
- `ENVIRONMENT_SLUG_CONFLICT` (`409`) → *"An environment with that slug already exists in this project. Choose a different slug."*
- `MEMBER_ALREADY_EXISTS` (`409`) → *"This user is already a member of the workspace."*

---

## 5. Testing & Real Browser Verification

- **Unit & component tests (`npm run test:web`):** [permissions-context.test.ts](../../apps/web/src/tests/permissions-context.test.ts) and [workspace-management.test.tsx](../../apps/web/src/tests/workspace-management.test.tsx) cover deny-by-default RBAC, pluralization, per-user context isolation, query keys, metadata redaction, domain errors, auto-selection, archive/create dialogs, last-environment protection, last-admin protection, and audit log drawers.
- **End-to-end tests (`npm run test:e2e`):** [run-e2e.mjs](../../scripts/run-e2e.mjs) launches isolated `api:4199`, `worker` (`tp-e2e-*` queue), and `web:5199` against `tracepilot_test` and Mailpit, executing both [auth-lifecycle.spec.ts](../../tests/e2e/auth-lifecycle.spec.ts) and [workspace-lifecycle.spec.ts](../../tests/e2e/workspace-lifecycle.spec.ts).
- **Screenshots:** Saved under `docs/screenshots/phase-3c/` (17 real Chrome captures covering dark/light overview, workspace switcher/list/create, project list/create/details, environments, members, role change, audit logs, workspace settings, read-only viewer UI, and mobile viewports).
