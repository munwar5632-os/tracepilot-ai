# Security Policy

## Scope

TracePilot AI is a **local-first development and portfolio project** designed to run on localhost with local Docker infrastructure (`127.0.0.1`). It has not undergone a formal third-party security audit and is not advertised as production-hardened for public multi-tenant hosting without additional review.

## Reporting a Vulnerability

Please **do not** disclose security vulnerabilities, exploit payloads, credentials, tokens, or sensitive logs in public GitHub issues or pull requests.

To report a suspected vulnerability responsibly:

1. Check the repository's **Security** tab on GitHub. If **Private Vulnerability Reporting** is enabled by the maintainer, submit the report there.
2. If private reporting is not enabled, open a minimal public issue titled `Security report request` asking to coordinate a private disclosure channel—**without** including technical vulnerability details, proof-of-concept code, or affected secrets.

When reporting privately, helpful details include:

- Affected component or file path (for example, `apps/api`, `apps/worker`, `apps/web`, or `apps/ai-service`)
- Reproduction steps using synthetic local data only
- Expected vs. actual security behavior and potential impact
- Suggested remediation (optional)

## Built-In Security Boundaries

- **Authentication & Sessions:** Argon2id password hashing, short-lived HS256 JWT access tokens, rotating `HttpOnly` refresh tokens with reuse family revocation, and CSRF protection headers.
- **Authorization & Isolation:** Resource-level RBAC (`ADMIN`, `DEVELOPER`, `VIEWER`) and explicit workspace/project/environment scoping on API queries, Socket.IO rooms, and MCP tool calls.
- **SSRF Protection:** Approved target allowlists, `http:`/`https:` restriction, DNS pinning, and blocking of loopback/RFC1918/link-local addresses unless explicitly configured for local development.
- **Secret Redaction:** Automatic redaction of credentials, bearer tokens, JWTs, cookies, passwords, and private keys prior to log persistence and AI context construction.
- **AI & MCP Safety:** Strictly read-only MCP tools with server-bound scope (no shell execution, arbitrary SQL, filesystem access, or Docker socket access). Retrieved logs and runbooks are treated as untrusted data.

## Local Security Best Practices

- Never commit `.env` files, real API keys, or database dumps.
- Bind local PostgreSQL, Redis, Mailpit, API, and AI ports to `127.0.0.1` only.
- Keep `MONITORING_ALLOW_LOOPBACK_TARGETS=false` outside explicit local development/testing.
- Rotate any secret immediately if it is accidentally logged, pasted, or committed.
- Review known dependency advisories documented in [README.md](README.md) and [docs/testing/final-defect-resolution-report.md](docs/testing/final-defect-resolution-report.md) before any non-local deployment.
