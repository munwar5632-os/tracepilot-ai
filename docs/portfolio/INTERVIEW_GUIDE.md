# Technical Interview Guide — TracePilot AI

## Important Files to Know
- **API entry & wiring:** `apps/api/src/server.ts`, `apps/api/src/app.ts`
- **Database schema & migrations:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/`
- **Monitoring & SSRF guard:** `packages/monitoring/`
- **Worker incident evaluator & email outbox:** `apps/worker/src/monitoring/incident-evaluator.ts`, `apps/worker/src/processors/email.processor.ts`
- **Internal MCP gateway:** `apps/api/src/modules/mcp/`
- **Conversational assistant API:** `apps/api/src/modules/assistant/`
- **Notifications & preferences:** `apps/api/src/modules/notifications/`
- **Python AI service:** `apps/ai-service/app/graph/workflow.py`, `assistant_workflow.py`, `app/mcp/server.py`, `app/mcp/client.py`
- **Prometheus metrics:** `apps/api/src/core/metrics.ts`

## Beginner Questions
1. **Why is AI optional in TracePilot AI?**
   Core monitoring (health checks, logs, metrics, incident detection, notifications) is deterministic and never depends on Ollama or FastAPI. If the AI runtime crashes or VRAM is exhausted, operators still receive alerts and telemetry.
2. **How does the frontend render AI Markdown safely?**
   `SafeMarkdown.tsx` parses Markdown into React elements directly without `dangerouslySetInnerHTML`, so injected `<script>` tags render strictly as inert text.

## Intermediate Questions
1. **How does refresh token rotation prevent token replay attacks?**
   Each refresh runs inside a PostgreSQL transaction using `SELECT ... FOR UPDATE`. Tokens are stored only as SHA-256 digests. If a rotated/revoked token is replayed, the entire token family and session are immediately revoked.
2. **How do you prevent duplicate notifications and email flooding?**
   `notifications` has a unique index on `(user_id, dedupe_key)`. Both the Express notification service and the standalone worker insert with conflict-do-nothing before creating an `email_deliveries` outbox row.
3. **Why use CPU for embeddings instead of GPU?**
   The target RTX 2050 only has 4 GB VRAM. Keeping `all-MiniLM-L6-v2` (384-dim) on CPU avoids evicting `qwen3:4b` from GPU memory during inference.

## Advanced Questions
1. **How do you enforce multi-tenant isolation inside MCP tools so the LLM can never access another workspace?**
   Tool Pydantic schemas use `extra="forbid"` and **do not include** `workspaceId`, `projectId`, or `environmentId`. Trusted scope is propagated from the authenticated Express server via HTTP headers (`X-Workspace-Id`, `X-Project-Id`, `X-Environment-Id`) and bound to the `McpScope` instance at server creation. `TracePilotMcpClient` also verifies submitted argument keys against the tool's discovered MCP `inputSchema` before calling `session.call_tool`.
2. **Why deterministic tool selection instead of unrestricted LLM tool calling?**
   Small quantized local models (`qwen3:4b`) are unreliable at free-form multi-step tool calling. Deterministic routing in LangGraph guarantees bounded execution (`max_tool_calls=4`), predictable latency, zero runaway loops, and verifiable audit trails while keeping the LLM focused on synthesis and citation-grounded explanation.
3. **How does citation validation prevent hallucinated references?**
   Every `E`-series telemetry item, `K`-series runbook chunk, and chat citation (`S`/`L`/`M`/`I`/`V`/`K`) is registered in an explicit allowed set built from real DB/MCP/RAG outputs. The LangGraph validator rejects unknown or duplicate IDs (including inline `K\d{3}` mentions) and allows at most one controlled retry.
