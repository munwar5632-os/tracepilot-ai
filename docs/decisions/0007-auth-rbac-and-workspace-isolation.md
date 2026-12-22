# ADR-0007: JWT + Rotating Refresh Tokens, RBAC & Workspace Isolation

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
TracePilot AI is multi-project and supports teams with different trust levels (`ADMIN`, `DEVELOPER`, `VIEWER`). Monitoring data and incident logs are sensitive operational records.

## Decision
- Short-lived **JWT access tokens** (`15m`) sent via `Authorization: Bearer`.
- Opaque **refresh tokens** (`7d`) stored **hashed only** in PostgreSQL inside `HttpOnly; SameSite=Lax` cookies, rotated on every refresh with **token-family reuse detection** (replay revokes the entire family).
- **Resource-level RBAC** verified on every `/projects/:projectId/*` route AND Socket.IO room join.
- **Repository-level tenant scoping:** every query requires `projectId`.
- **Service ingestion API keys:** opaque random tokens hashed with SHA-256 + `SERVICE_INGEST_KEY_PEPPER`, displayed only once on creation.

## Alternatives Considered
- **Long-lived static JWTs:** Rejected. Cannot safely revoke compromised tokens.
- **Server-side cookie sessions only:** Slightly less clean for Socket.IO handshakes and API clients; hybrid short-lived JWT + rotating `HttpOnly` refresh cookie gives good ergonomics and revocability.

## Consequences / Trade-offs
- **Pros:** Strong session security, instant logout/password-reset revocation, defense against cross-tenant leaks.
- **Cons:** Slightly more auth plumbing (rotation + reuse detection + session UI), well worth it for a portfolio-grade security posture.
