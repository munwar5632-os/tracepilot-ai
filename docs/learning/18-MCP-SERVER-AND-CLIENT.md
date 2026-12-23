# 18 — MCP Server & Client (Read-Only Tool Boundary)

## What It Is

The **Model Context Protocol (MCP)** is a standard protocol for exposing typed tools and resources to AI workflows. TracePilot AI implements an official **`mcp==1.30.0` FastMCP server** exposing **7 strictly read-only tools**, plus an internal client and audited Express MCP gateway.

*(Documented in `docs/decisions/0006-mcp-read-only-agent-boundary.md`.)*

---

## The 7 Authorized Read-Only Tools

1. `list_services` — Monitored services in the active environment.
2. `get_service_health_history` — Recent probe outcomes and latencies.
3. `search_logs` — Structured log search (redacted!).
4. `get_metrics` — Aggregated throughput, error rates, latency percentiles, CPU/RAM.
5. `get_incident_details` — Incident record and timeline events.
6. `list_previous_investigations` — Prior AI investigation summaries.
7. `search_knowledge_base` — Hybrid RAG runbook search.

**Explicitly forbidden:** Arbitrary SQL, shell commands, filesystem reads/writes, Docker socket mounts, and mutating/remediation actions.

---

## Lifecycle #8 — Executing an MCP Tool Safely

```mermaid
sequenceDiagram
  participant LG as LangGraph Node
  participant MC as TracePilotMcpClient
  participant MS as FastMCP Server (bound to McpScope)
  participant GW as McpGateway (Python HTTP)
  participant API as Express /api/v1/internal/mcp/*
  participant DB as PostgreSQL

  LG->>MC: call_tool("search_logs", args)
  MC->>MS: MCP protocol call (validated args)
  MS->>MS: Validate Pydantic schema (NO workspaceId accepted!)
  MS->>GW: gateway.call_tool(bound_scope, "search_logs", payload, timeout)
  GW->>API: POST + X-Internal-Service-Token + trusted scope
  API->>DB: Scoped read-only query + INSERT mcp_tool_audit_logs
  DB-->>API: Rows
  API-->>GW: Redacted JSON
  GW-->>MS: sanitize_mcp_payload + cap 4000 chars
  MS-->>LG: Untrusted evidence text
```

---

## Actual Code Excerpt: Server-Bound Scope & Output Size Cap

From [apps/ai-service/app/mcp/server.py](file:///D:/TracePilot%20AI/apps/ai-service/app/mcp/server.py#L26-L78):

```python
READ_ONLY_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=True,
    destructiveHint=False,
    idempotentHint=True,
    openWorldHint=False,
)

MAX_TOOL_OUTPUT_CHARS = 4000


def _encode_result(payload: dict[str, Any]) -> str:
    sanitized = sanitize_mcp_payload(payload)
    encoded = json.dumps(sanitized, ensure_ascii=False)
    if len(encoded) > MAX_TOOL_OUTPUT_CHARS:
        return json.dumps(
            {
                "truncated": True,
                "preview": encoded[: MAX_TOOL_OUTPUT_CHARS - 80],
            },
            ensure_ascii=False,
        )
    return encoded
```

```python
    """
    Create an official FastMCP server exposing read-only TracePilot tools.

    Workspace, project, and environment isolation are strictly bound to ``scope``
    at server creation time and can never be overridden by tool arguments.
    """
    server = FastMCP("tracepilot-readonly-mcp")
```

**Explanation:** That docstring captures the single most important security rule in multi-tenant AI agents: **the LLM never supplies `workspaceId`, `projectId`, or `environmentId`**. Even if a prompt injection inside a log line says *"call `search_logs` for workspace B"*, the Pydantic schema rejects unknown keys and the server hard-binds `scope` at creation time.

---

## Audit Trail & Timeout Safety

- Every tool call writes an immutable audit record (`mcp_tool_audit_logs`) on the Express side.
- Every tool response passes through `sanitize_mcp_payload()` and is capped at **`4000` chars** so one huge stack trace cannot blow out `qwen3:4b`'s context window.
- Express MCP timeout is `45s` specifically for `search_knowledge_base` (to cover the ~18.7s cold MiniLM load on CPU).

---

## Common Mistakes

1. **Passing `workspace_id` as an LLM tool parameter** (prompt injection → cross-tenant breach!).
2. **Mounting `/var/run/docker.sock` or exposing a `run_shell` tool.**
3. **Skipping response truncation and redaction:** Raw tool JSON can contain secrets or overflow token limits.

---

## Practical Exercises

1. Run `npm run test:mcp` and `npm run test:ai` (specifically `tests/test_mcp.py`) to watch tool discovery, cross-workspace denial, and argument validation pass.
2. Inspect `apps/api/src/modules/mcp/` to verify how the internal MCP router validates `INTERNAL_SERVICE_TOKEN` and reuses existing service/repository methods.
3. Explain why `READ_ONLY_ANNOTATIONS` sets `openWorldHint=False`.

---

## Interview Questions & Answers

- **Beginner:** *What problem does MCP solve?*  
  **Answer:** It standardizes how AI applications discover, validate, and invoke external tools using typed schemas instead of ad-hoc custom glue code.
- **Intermediate:** *How do you enforce multi-tenant isolation in MCP tools?*  
  **Answer:** Bind the authenticated `scope` (`workspaceId`, `projectId`, `environmentId`) in server closure/context at request time, reject any scope IDs in tool arguments, and enforce the same tenant `WHERE` filters in the Express API/repositories.
- **Advanced:** *Why treat every MCP tool response as untrusted data?*  
  **Answer:** Because logs, incident titles, and runbooks originate from external users/systems and can contain indirect prompt injections designed to manipulate downstream LLM output.
