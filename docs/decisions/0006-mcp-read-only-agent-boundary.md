# ADR-0006: Strictly Read-Only MCP Tools & Human Approval Gate

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
An incident investigation agent reads untrusted external inputs: application logs, HTTP error messages, service metadata, and uploaded runbooks. Prompt-injection attacks embedded inside logs could attempt to hijack agent behavior, exfiltrate cross-tenant data, or trigger destructive infrastructure actions.

## Decision
- Expose only **read-only Model Context Protocol (MCP) tools** backed by scoped `/api/v1/internal/mcp/*` endpoints.
- Inject `projectId` from the trusted API layer — never let the LLM choose or mutate tenant scope.
- **Explicitly forbid** shell execution, arbitrary HTTP requests, filesystem writes, and **Docker socket access** inside `apps/ai-service`.
- Wrap all logs/chunks/metrics in `<untrusted_evidence>` delimiters and enforce bounded tool call counts and step limits.
- Log every tool execution in `agent_tool_executions`.
- Reserve an explicit **human approval workflow** (`PROPOSED` → `APPROVED`/`REJECTED`) before any future corrective/mutating action is ever introduced.

## Alternatives Considered
- **Direct SQL access from the LLM:** Rejected. Severe injection and tenant-leak risk.
- **Giving the agent Docker socket / restart permissions in MVP:** Rejected. Unacceptable blast radius for a local LLM handling untrusted log strings.

## Consequences / Trade-offs
- **Pros:** Strong defense-in-depth; prompt injection cannot mutate state, restart containers, or cross tenant boundaries.
- **Cons:** Agent investigates and *recommends* actions rather than auto-remediating in MVP — which is the right trade-off for reliability and safety.
