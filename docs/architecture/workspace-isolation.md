# Workspace Isolation & Concurrency Architecture (Phase 2E)

This document explains how TracePilot AI guarantees strict multi-tenant workspace isolation at both the **PostgreSQL database layer** and the **application service/repository layer**, including transaction boundaries, last-admin concurrency locking, and archive semantics.

---

## 1. Layered Tenant Isolation Model

```mermaid
flowchart LR
  Client["Client Request"] --> MW["authenticate + requireVerifiedEmail + requireWorkspaceAccess"]
  MW --> RBAC["requirePermission"]
  RBAC --> Svc["Service (DB Transaction + In-Tx Re-Check)"]
  Svc --> Repo["Repository (Compound workspaceId + projectId Filters)"]
  Repo --> DB["PostgreSQL Constraints & Composite FKs"]
```

### 1.1 Guarantees Enforced by PostgreSQL (`schema.prisma` + migrations)

| Constraint | Table(s) | Guarantee |
| --- | --- | --- |
| `UNIQUE (workspace_id, user_id)` | `workspace_members` | Prevents duplicate memberships for the same user in a workspace. |
| `UNIQUE (workspace_id, slug)` | `projects` | Project slugs are unique within a workspace; identical slugs are allowed across different workspaces. |
| `UNIQUE (id, workspace_id)` | `projects` | Enables composite parent-ownership foreign keys from child tables. |
| `FOREIGN KEY (project_id, workspace_id) REFERENCES projects(id, workspace_id)` | `environments` | Physically prevents an environment from referencing a project in a different workspace. |
| `UNIQUE (project_id, slug)` | `environments` | Environment slugs are unique per project. |
| `ON DELETE SET NULL` | `audit_logs.workspace_id`, `audit_logs.actor_user_id` | Preserves immutable audit history even if a workspace or user is later removed. |

### 1.2 Guarantees Enforced by Application Authorization & Repositories

- **No Unrestricted Lookups by ID Alone:** Every repository method scoping projects, environments, members, or audit logs includes `workspaceId` (and `projectId` for environments) in its `WHERE` clause.
- **No Archived Parent Access:** Active queries filter `archivedAt: null` on both the resource and its ancestor workspace/project.
- **No Cross-Tenant Count Leaks:** List endpoints compute `_count` strictly within the authorized workspace scope (`archivedAt: null` for active projects).
- **Audit Log Isolation:** `GET /workspaces/:workspaceId/audit-logs` strictly filters `where: { workspaceId }`, ensuring global auth records (`workspaceId IS NULL`) and other workspaces' events are never returned. Output metadata defensively strips forbidden keys (`password`, `passwordHash`, `token`, `tokenHash`, `secret`, `authorization`, `cookie`, `body`).

---

## 2. Transaction Boundaries

| Operation | Atomic Steps Inside Single PostgreSQL Transaction |
| --- | --- |
| Create Workspace | Insert `workspaces` row + insert creator `workspace_members` (`ADMIN`) + `WORKSPACE_CREATED` & `MEMBER_ADDED` audit rows. Bounded slug collision retry (`5` attempts). |
| Update / Archive Workspace | In-tx permission re-check + conditional `updateMany({ where: { id, archivedAt: null } })` + audit row. |
| Add Member | `FOR SHARE` lock on workspace (`archived_at IS NULL`) + in-tx `MEMBER_ADD` check + eligible active verified user lookup + insert `workspace_members` + `MEMBER_ADDED` audit row. |
| Change Member Role / Remove Member | `FOR SHARE` lock on workspace + deterministic `SELECT ... FROM workspace_members WHERE workspace_id = $1 ORDER BY id ASC FOR UPDATE` + in-tx `ADMIN` role check + last-admin invariant check + update/delete + audit row. |
| Create Project | In-tx `PROJECT_CREATE` check + insert `projects` + insert default `Development` environment (`type=DEVELOPMENT`, `slug=development`) + `PROJECT_CREATED` & `ENVIRONMENT_CREATED` audit rows. |
| Update / Archive Project | In-tx permission check + conditional `updateMany({ where: { id, workspaceId, archivedAt: null } })` + audit row. |
| Create / Update Environment | In-tx permission check + active parent project lookup (`workspaceId` + `projectId`) + mutation + audit row. |
| Delete Environment | In-tx `ENVIRONMENT_DELETE` check + active parent project lookup + `FOR UPDATE` lock on project environments (`ORDER BY id ASC`) + last-environment protection (`length <= 1` → `409`) + delete + `ENVIRONMENT_DELETED` audit row. |

---

## 3. Last-Admin Concurrency Protection

A naive `COUNT(*) WHERE role = 'ADMIN'` followed by an `UPDATE`/`DELETE` suffers from write skew under concurrent requests (two admins simultaneously removing or demoting each other could leave zero admins).

TracePilot AI prevents this via deterministic row-level locking:

```sql
-- 1. Prevent concurrent workspace archive
SELECT id, archived_at
FROM workspaces
WHERE id = $1::uuid
FOR SHARE;

-- 2. Lock ALL memberships in the workspace in deterministic ID order (prevents deadlocks)
SELECT id, user_id, role
FROM workspace_members
WHERE workspace_id = $1::uuid
ORDER BY id ASC
FOR UPDATE;
```

- **Concurrent Removal:** Both transactions compete for the workspace's `FOR UPDATE` locks. The winner sees `adminCount = 2`, deletes the target admin, and commits (`200`). The second transaction wakes up, observes `adminCount = 1`, and fails cleanly (`404` if it was itself removed, or `409 LAST_ADMIN_PROTECTED` if it remained the last admin).
- **Concurrent Demotion:** The winner sees `adminCount = 2`, demotes the target, and commits (`200`). The second sees either its own role is no longer `ADMIN` (`403`) or `adminCount = 1` (`409 LAST_ADMIN_PROTECTED`).

---

## 4. Archive & Recovery Policy

- **Soft Archive Only:** `POST /workspaces/:workspaceId/archive` and `POST /workspaces/:workspaceId/projects/:projectId/archive` set `archived_at = now()` instead of hard-deleting records.
- **Active Route Behavior:** Once archived, a workspace (and all its projects, environments, members, and audit logs via API) returns `HTTP 404` on normal active routes.
- **Future Recovery:** Administrative restoration (clearing `archived_at`) is intentionally out of scope for Phase 2E and can be added in a dedicated admin recovery workflow without data loss.
- **Environment Deletion Guard:** Deleting the last remaining environment in a project returns `409 LAST_ENVIRONMENT_PROTECTED`. Future monitoring phases will extend this guard with `ON DELETE RESTRICT` foreign keys for registered services and telemetry.
