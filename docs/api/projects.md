# Projects & Environments API (Phase 2E)

Base URL (local dev): `http://127.0.0.1:4100/api/v1`
All endpoints require a valid Bearer JWT, verified email, and active membership in `:workspaceId`.

---

## 1. Projects

| Method | Path | Permission | Success |
| --- | --- | --- | --- |
| `GET` | `/workspaces/:workspaceId/projects` | `PROJECT_READ` (`VIEWER`+) | `200` |
| `POST` | `/workspaces/:workspaceId/projects` | `PROJECT_CREATE` (`ADMIN`, `DEVELOPER`) | `201` |
| `GET` | `/workspaces/:workspaceId/projects/:projectId` | `PROJECT_READ` (`VIEWER`+) | `200` |
| `PATCH` | `/workspaces/:workspaceId/projects/:projectId` | `PROJECT_UPDATE` (`ADMIN`, `DEVELOPER`) | `200` |
| `POST` | `/workspaces/:workspaceId/projects/:projectId/archive` | `PROJECT_ARCHIVE` (`ADMIN`) | `200` |

### `POST /workspaces/:workspaceId/projects`
Automatically creates a default `Development` environment (`slug: "development"`, `type: "DEVELOPMENT"`) inside the same PostgreSQL transaction.

Request (`slug` and `description` are optional):
```json
{
  "name": "AI Support Desk",
  "description": "Customer support application"
}
```
Response (`201 Created`):
```json
{
  "success": true,
  "data": {
    "project": {
      "id": "uuid",
      "workspaceId": "uuid",
      "name": "AI Support Desk",
      "slug": "ai-support-desk",
      "description": "Customer support application",
      "createdById": "uuid",
      "environmentCount": 1,
      "createdAt": "2026-12-20T05:12:00.000Z",
      "updatedAt": "2026-12-20T05:12:00.000Z"
    }
  },
  "requestId": "correlation-id"
}
```
- Explicit `slug` conflicts within the same workspace return `409 PROJECT_SLUG_CONFLICT`.
- Auto-generated slugs retry up to 5 times with a cryptographic suffix on collision.
- Archived projects return `404` and are excluded from active listings.

---

## 2. Environments

| Method | Path | Permission | Success |
| --- | --- | --- | --- |
| `GET` | `/workspaces/:workspaceId/projects/:projectId/environments` | `ENVIRONMENT_READ` (`VIEWER`+) | `200` |
| `POST` | `/workspaces/:workspaceId/projects/:projectId/environments` | `ENVIRONMENT_CREATE` (`ADMIN`, `DEVELOPER`) | `201` |
| `GET` | `/workspaces/:workspaceId/projects/:projectId/environments/:environmentId` | `ENVIRONMENT_READ` (`VIEWER`+) | `200` |
| `PATCH` | `/workspaces/:workspaceId/projects/:projectId/environments/:environmentId` | `ENVIRONMENT_UPDATE` (`ADMIN`, `DEVELOPER`) | `200` |
| `DELETE` | `/workspaces/:workspaceId/projects/:projectId/environments/:environmentId` | `ENVIRONMENT_DELETE` (`ADMIN`, `DEVELOPER`) | `200` |

Supported `type` values: `DEVELOPMENT`, `STAGING`, `PRODUCTION`, `CUSTOM`.

### `POST .../environments`
Request (`slug` optional, `type` defaults to `CUSTOM`):
```json
{ "name": "Staging", "type": "STAGING" }
```
Response (`201 Created`):
```json
{
  "success": true,
  "data": {
    "environment": {
      "id": "uuid",
      "workspaceId": "uuid",
      "projectId": "uuid",
      "name": "Staging",
      "slug": "staging",
      "type": "STAGING",
      "createdAt": "2026-12-20T05:15:00.000Z",
      "updatedAt": "2026-12-20T05:15:00.000Z"
    }
  },
  "requestId": "correlation-id"
}
```

### Error Responses
- `404 NOT_FOUND`: wrong parent workspace, wrong parent project, or archived parent workspace/project.
- `409 ENVIRONMENT_SLUG_CONFLICT`: duplicate environment slug inside the same project.
- `409 LAST_ENVIRONMENT_PROTECTED`: attempting to delete the last remaining environment in a project.
- `403 FORBIDDEN`: `VIEWER` attempting to create, update, or delete environments.
