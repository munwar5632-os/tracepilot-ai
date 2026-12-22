# Authorization & RBAC Flow Architecture (Phase 2E)

This document defines TracePilot AI's deny-by-default Role-Based Access Control (RBAC) model, request authorization pipeline, permission matrix, and HTTP status conventions.

---

## 1. Core Principles

1. **Workspace-Scoped Roles Only:** Roles (`ADMIN`, `DEVELOPER`, `VIEWER`) belong strictly to `workspace_members`. There is no global user role, and a user may hold different roles across different workspaces.
2. **Database Is Authoritative:** Every protected request resolves live membership from PostgreSQL (`workspace_members` joined with active `workspaces`). Roles are **never** embedded in JWTs and **never** trusted from headers, query parameters, request bodies, or frontend state.
3. **Role Changes Take Effect Immediately:** Promoting, demoting, or removing a member applies on the very next HTTP request without issuing or revoking JWTs.
4. **Deny-by-Default:** Unknown roles, unknown permissions, or missing middleware context always deny access.
5. **Verified Email Gate:** Workspace/business endpoints require a verified email (`emailVerifiedAt !== null`). Unverified users retain access to authentication, verification, and session endpoints only.
6. **Non-Disclosure of Cross-Tenant Existence:** Accessing a workspace (or any child resource) where the user lacks active membership — or where the parent workspace/project is archived — returns `HTTP 404`, never `HTTP 403`.

---

## 2. Permission Matrix

| Permission | `ADMIN` | `DEVELOPER` | `VIEWER` |
| --- | :---: | :---: | :---: |
| `WORKSPACE_READ` | Yes | Yes | Yes |
| `WORKSPACE_UPDATE` | Yes | No | No |
| `WORKSPACE_ARCHIVE` | Yes | No | No |
| `MEMBER_READ` | Yes | Yes | Yes |
| `MEMBER_ADD` | Yes | No | No |
| `MEMBER_UPDATE_ROLE` | Yes | No | No |
| `MEMBER_REMOVE` | Yes | No | No |
| `PROJECT_READ` | Yes | Yes | Yes |
| `PROJECT_CREATE` | Yes | Yes | No |
| `PROJECT_UPDATE` | Yes | Yes | No |
| `PROJECT_ARCHIVE` | Yes | No | No |
| `ENVIRONMENT_READ` | Yes | Yes | Yes |
| `ENVIRONMENT_CREATE` | Yes | Yes | No |
| `ENVIRONMENT_UPDATE` | Yes | Yes | No |
| `ENVIRONMENT_DELETE` | Yes | Yes | No |
| `AUDIT_LOG_READ` | Yes | No | No |

Source of truth: [permissions.ts](../../apps/api/src/authorization/permissions.ts) and [role-permissions.ts](../../apps/api/src/authorization/role-permissions.ts).

---

## 3. Protected Request Authorization Flow

```mermaid
flowchart TD
  Req["Incoming Request"] --> RL["Redis IP Rate Limiter (120/60s)"]
  RL --> Auth["authenticate: Verify HS256 JWT + Live Session + ACTIVE User"]
  Auth -->|Fail| R401["401 UNAUTHORIZED"]
  Auth -->|Pass| VE["requireVerifiedEmail: Check emailVerifiedAt != null"]
  VE -->|Fail| R403V["403 FORBIDDEN (Email verification required)"]
  VE -->|Pass| HasWS{"Route scoped to :workspaceId?"}
  HasWS -->|No| ValNoWS["Validate Query/Body (Zod)"]
  ValNoWS --> Ctrl["Controller -> Service -> Repository"]
  HasWS -->|Yes| ValUUID["Validate :workspaceId UUID"]
  ValUUID -->|Invalid| R400["400 VALIDATION_ERROR"]
  ValUUID -->|Valid| ResWS["requireWorkspaceAccess: Live DB membership + archivedAt IS NULL"]
  ResWS -->|Not found / archived / non-member| R404["404 NOT_FOUND"]
  ResWS -->|DB down| R503["503 SERVICE_UNAVAILABLE"]
  ResWS -->|Found| Perm["requirePermission(perm): Deny-by-default check"]
  Perm -->|Denied| R403P["403 FORBIDDEN"]
  Perm -->|Allowed| ValWS["Validate Params/Query/Body (strict Zod)"]
  ValWS --> TxRe["Service Mutation: Re-check membership & permission in DB tx"]
  TxRe --> Resp["Mapped Safe JSON Response + requestId"]
```

---

## 4. HTTP Status Conventions

| Status | Code | Meaning |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | Malformed UUID, invalid cursor, invalid role, or rejected unexpected body fields (`.strict()`). |
| `401` | `UNAUTHORIZED` | Missing/invalid/expired JWT, revoked session, or inactive account. |
| `403` | `FORBIDDEN` | Authenticated but email unverified, or authenticated verified member lacks required permission. |
| `404` | `NOT_FOUND` | Workspace, member, project, or environment missing, archived, or owned by another workspace/project. |
| `409` | `CONFLICT` / `LAST_ADMIN_PROTECTED` / `MEMBER_ALREADY_EXISTS` / `PROJECT_SLUG_CONFLICT` / `ENVIRONMENT_SLUG_CONFLICT` / `LAST_ENVIRONMENT_PROTECTED` | Business invariant or uniqueness conflict. |
| `429` | `RATE_LIMIT_EXCEEDED` | Redis rate limit exceeded (`Retry-After` header included). |
| `503` | `SERVICE_UNAVAILABLE` | Required PostgreSQL or Redis dependency unavailable (fail-closed). |

---

## 5. Transactional Re-Check for Sensitive Mutations

Before committing mutations (`updateWorkspace`, `archiveWorkspace`, `addMember`, `updateMemberRole`, `removeMember`, `createProject`, `updateProject`, `archiveProject`, `createEnvironment`, `updateEnvironment`, `deleteEnvironment`), services call `assertWorkspacePermissionInTx` (or inspect locked membership rows inside `FOR UPDATE`) inside the PostgreSQL transaction so concurrent role changes or removals cannot authorize stale mutations.
