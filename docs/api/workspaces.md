# Workspaces, Members & Audit Logs API (Phase 2E)

Base URL (local dev): `http://127.0.0.1:4100/api/v1`
All endpoints require:
1. `Authorization: Bearer <accessToken>` (valid HS256 JWT + active session)
2. Verified email (`emailVerified: true`; otherwise `403 FORBIDDEN`)

Architecture: [authorization-flow.md](../architecture/authorization-flow.md) | [workspace-isolation.md](../architecture/workspace-isolation.md)

---

## 1. Workspaces

| Method | Path | Min Role / Permission | Success |
| --- | --- | --- | --- |
| `GET` | `/workspaces` | Verified user | `200` |
| `POST` | `/workspaces` | Verified user | `201` |
| `GET` | `/workspaces/:workspaceId` | `WORKSPACE_READ` (`VIEWER`+) | `200` |
| `PATCH` | `/workspaces/:workspaceId` | `WORKSPACE_UPDATE` (`ADMIN`) | `200` |
| `POST` | `/workspaces/:workspaceId/archive` | `WORKSPACE_ARCHIVE` (`ADMIN`) | `200` |

### `GET /workspaces` Query Params
- `limit` (default `20`, max `100`), `cursor` (opaque base64url), `search` (name/slug), `sort` (`createdAt` | `name`), `order` (`asc` | `desc`).

### `POST /workspaces`
Request:
```json
{ "name": "Acme Engineering" }
```
Response (`201 Created`):
```json
{
  "success": true,
  "data": {
    "workspace": {
      "id": "uuid",
      "name": "Acme Engineering",
      "slug": "acme-engineering-workspace-1a2b3c4d",
      "role": "ADMIN",
      "projectCount": 0,
      "memberCount": 1,
      "createdAt": "2026-12-20T05:00:00.000Z",
      "updatedAt": "2026-12-20T05:00:00.000Z",
      "archivedAt": null
    }
  },
  "requestId": "correlation-id"
}
```

### `PATCH /workspaces/:workspaceId`
Request (strict — rejects `slug`, `createdById`, `archivedAt`, `role`, etc.):
```json
{ "name": "Acme Platform" }
```

### `POST /workspaces/:workspaceId/archive`
Response (`200 OK`): `{ "success": true, "message": "Workspace archived.", "requestId": "..." }`

---

## 2. Members

| Method | Path | Permission | Success |
| --- | --- | --- | --- |
| `GET` | `/workspaces/:workspaceId/members` | `MEMBER_READ` (`VIEWER`+) | `200` |
| `POST` | `/workspaces/:workspaceId/members` | `MEMBER_ADD` (`ADMIN`) | `201` |
| `PATCH` | `/workspaces/:workspaceId/members/:memberId` | `MEMBER_UPDATE_ROLE` (`ADMIN`) | `200` |
| `DELETE` | `/workspaces/:workspaceId/members/:memberId` | `MEMBER_REMOVE` (`ADMIN`) | `200` |

### `GET /workspaces/:workspaceId/members` Query Params
- `limit` (default `20`, max `100`), `cursor`, `role` (`ADMIN` | `DEVELOPER` | `VIEWER`), `search` (name/email).

### `POST /workspaces/:workspaceId/members`
Adds an existing **active, verified** user by email (no auto-creation, no external invitations).
```json
{ "email": "developer@example.com", "role": "DEVELOPER" }
```
Response (`201 Created`):
```json
{
  "success": true,
  "data": {
    "member": {
      "id": "uuid",
      "workspaceId": "uuid",
      "userId": "uuid",
      "role": "DEVELOPER",
      "fullName": "Jane Developer",
      "email": "developer@example.com",
      "joinedAt": "2026-12-20T05:05:00.000Z",
      "updatedAt": "2026-12-20T05:05:00.000Z"
    }
  },
  "requestId": "correlation-id"
}
```
Errors:
- `400 VALIDATION_ERROR`: account missing, unverified, or inactive (generic message to prevent enumeration), or invalid role.
- `409 MEMBER_ALREADY_EXISTS`: user already belongs to this workspace.

### `PATCH /workspaces/:workspaceId/members/:memberId`
Request: `{ "role": "VIEWER" }`
Errors: `409 LAST_ADMIN_PROTECTED` when attempting to demote the last `ADMIN`.

### `DELETE /workspaces/:workspaceId/members/:memberId`
Response (`200 OK`): `{ "success": true, "message": "Member removed from workspace.", "requestId": "..." }`
Errors: `409 LAST_ADMIN_PROTECTED` when attempting to remove the last `ADMIN`.

---

## 3. Workspace Audit Logs (Read-Only, `ADMIN` Only)

`GET /workspaces/:workspaceId/audit-logs`

Query params:
- `limit` (default `20`, max `100`), `cursor`
- `action` (e.g. `PROJECT_CREATED`, `MEMBER_ROLE_CHANGED`)
- `actorUserId` (UUID)
- `resourceType` (`workspace` | `workspace_member` | `project` | `environment`)
- `resourceId`
- `from` / `to` (ISO-8601 datetime with offset; `from <= to`)

Audited Phase 2E actions:
`WORKSPACE_CREATED`, `WORKSPACE_UPDATED`, `WORKSPACE_ARCHIVED`, `MEMBER_ADDED`, `MEMBER_ROLE_CHANGED`, `MEMBER_REMOVED`, `PROJECT_CREATED`, `PROJECT_UPDATED`, `PROJECT_ARCHIVED`, `ENVIRONMENT_CREATED`, `ENVIRONMENT_UPDATED`, `ENVIRONMENT_DELETED`.

Response (`200 OK`):
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "workspaceId": "uuid",
      "action": "MEMBER_ROLE_CHANGED",
      "resourceType": "workspace_member",
      "resourceId": "uuid",
      "correlationId": "req-id",
      "metadata": { "targetUserId": "uuid", "previousRole": "DEVELOPER", "newRole": "VIEWER" },
      "createdAt": "2026-12-20T05:10:00.000Z",
      "actor": { "id": "uuid", "fullName": "Admin User", "email": "admin@example.com" }
    }
  ],
  "pagination": {
    "mode": "cursor",
    "nextCursor": "eyJ0cyI6Ii4uLiIsImlkIjoiLi4uIn0",
    "hasMore": true,
    "limit": 20
  },
  "requestId": "correlation-id"
}
```
No `PATCH`, `PUT`, or `DELETE` endpoints exist for audit logs.
