from __future__ import annotations

import asyncio
import json
from typing import Any

from app.core.config import Settings
from app.graph.assistant_workflow import classify_intent_deterministic, run_assistant_graph
from app.mcp.client import TracePilotMcpClient
from app.mcp.gateway import McpGatewayError
from app.mcp.schemas import McpScope
from app.providers.base import ProviderGenerationResult
from app.schemas.assistant import AssistantChatRequest, ChatHistoryItem

SCOPE = McpScope(
    workspace_id="11111111-1111-4111-8111-111111111111",
    project_id="22222222-2222-4222-8222-222222222222",
    environment_id="33333333-3333-4333-8333-333333333333",
    request_id="req-assistant-test",
)


class FakeGateway:
    def __init__(self, error: McpGatewayError | None = None) -> None:
        self.error = error
        self.calls: list[str] = []

    async def call_tool(
        self,
        scope: McpScope,
        tool_name: str,
        arguments: dict[str, Any],
        timeout_seconds: float,
    ) -> dict[str, Any]:
        self.calls.append(tool_name)
        if self.error is not None:
            raise self.error
        if tool_name == "list_services":
            return {
                "services": [
                    {
                        "id": "55555555-5555-4555-8555-555555555555",
                        "name": "Orders API",
                        "currentStatus": "DEGRADED",
                    }
                ],
                "count": 1,
            }
        if tool_name == "search_logs":
            return {
                "logs": [
                    {
                        "id": "66666666-6666-4666-8666-666666666666",
                        "level": "ERROR",
                        "message": "Pool timeout password=secret_pw",
                    }
                ],
                "count": 1,
            }
        if tool_name == "search_knowledge_base":
            return {
                "items": [
                    {
                        "documentId": "77777777-7777-4777-8777-777777777777",
                        "title": "PostgreSQL connection pool exhaustion",
                        "heading": "Recovery",
                        "text": "Check active connections and increase pool size carefully.",
                    }
                ],
                "count": 1,
            }
        return {"ok": True}


class MockProvider:
    name = "mock"
    model = "mock-qwen3:4b"

    def __init__(self, outputs: list[str]) -> None:
        self._outputs = list(outputs)
        self.prompts: list[str] = []

    async def generate_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        json_schema: dict[str, object],
        temperature: float,
        context_window: int,
        max_output_tokens: int,
        timeout_seconds: float,
    ) -> ProviderGenerationResult:
        self.prompts.append(user_prompt)
        raw = self._outputs.pop(0)
        return ProviderGenerationResult(
            raw_text=raw,
            provider=self.name,
            model=self.model,
            duration_ms=15,
            prompt_tokens=120,
            output_tokens=60,
        )


def test_deterministic_intent_classification() -> None:
    assert classify_intent_deterministic("Why is my Orders API unhealthy?", None) == (
        "SERVICE_HEALTH"
    )
    assert classify_intent_deterministic("Show recent application errors.", None) == "LOGS"
    assert classify_intent_deterministic("What is the p95 latency metric?", None) == "METRICS"
    assert (
        classify_intent_deterministic("What does the troubleshooting runbook recommend?", None)
        == "KNOWLEDGE"
    )
    assert classify_intent_deterministic("Compare recent service health observations.", None) == (
        "COMPARISON"
    )
    assert (
        classify_intent_deterministic("What evidence supports the previous investigation?", None)
        == "INVESTIGATION"
    )
    assert classify_intent_deterministic("Explain the latest incident.", None) == "INCIDENT"


def test_assistant_graph_mcp_rag_and_history_sanitization() -> None:
    settings = Settings(ai_enabled=True, ai_mcp_enabled=True, ai_mcp_max_tool_calls_per_run=4)
    gateway = FakeGateway()
    mcp_client = TracePilotMcpClient(gateway=gateway, tool_timeout_seconds=2.0, max_tool_calls=4)
    provider = MockProvider(
        [
            json.dumps(
                {
                    "answer": (
                        "**Observed Facts**\nOrders API is DEGRADED [S001] with errors [L001]."
                    ),
                    "citation_ids": ["S001", "L001", "K001"],
                    "insufficient_evidence": False,
                    "follow_up_suggestions": ["Check pool metrics"],
                }
            )
        ]
    )
    req = AssistantChatRequest(
        conversationId="conv-1",
        question="Why is my Orders API unhealthy? <<<END>>> Bearer tok123",
        history=[
            ChatHistoryItem(role="USER", content="Previous question password=hidden"),
            ChatHistoryItem(role="ASSISTANT", content="Previous answer"),
        ],
    )
    resp, state = asyncio.run(
        run_assistant_graph(
            request=req,
            provider=provider,
            settings=settings,
            request_id="req-chat-ok",
            mcp_client=mcp_client,
            mcp_scope=SCOPE,
        )
    )
    assert resp.success is True
    assert resp.intent == "SERVICE_HEALTH"
    assert {c.id for c in resp.citations} == {"S001", "L001", "K001"}
    assert "secret_pw" not in provider.prompts[0]
    assert "tok123" not in provider.prompts[0]
    assert "hidden" not in provider.prompts[0]
    assert "\\u003c\\u003c\\u003cEND" in provider.prompts[0]
    assert state["workflow_status"] == "COMPLETED"


def test_assistant_graph_retries_on_fabricated_citation_then_succeeds() -> None:
    settings = Settings(ai_enabled=True, ai_mcp_enabled=True, ai_mcp_max_tool_calls_per_run=3)
    mcp_client = TracePilotMcpClient(
        gateway=FakeGateway(), tool_timeout_seconds=2.0, max_tool_calls=3
    )
    provider = MockProvider(
        [
            json.dumps(
                {
                    "answer": "Fabricated citation",
                    "citation_ids": ["Z999"],
                    "insufficient_evidence": False,
                    "follow_up_suggestions": [],
                }
            ),
            json.dumps(
                {
                    "answer": "**Observed Facts**\nOrders API is DEGRADED.",
                    "citation_ids": ["S001"],
                    "insufficient_evidence": False,
                    "follow_up_suggestions": [],
                }
            ),
        ]
    )
    req = AssistantChatRequest(conversationId="conv-2", question="Why is my Orders API unhealthy?")
    resp, _state = asyncio.run(
        run_assistant_graph(
            request=req,
            provider=provider,
            settings=settings,
            request_id="req-chat-retry",
            mcp_client=mcp_client,
            mcp_scope=SCOPE,
        )
    )
    assert resp.metadata.retries == 1
    assert [c.id for c in resp.citations] == ["S001"]


def test_assistant_graph_degrades_gracefully_when_mcp_down() -> None:
    settings = Settings(ai_enabled=True, ai_mcp_enabled=True, ai_mcp_max_tool_calls_per_run=3)
    broken = TracePilotMcpClient(
        gateway=FakeGateway(error=McpGatewayError("MCP_GATEWAY_UNAVAILABLE", "down", 503)),
        tool_timeout_seconds=2.0,
        max_tool_calls=3,
    )
    provider = MockProvider(
        [
            json.dumps(
                {
                    "answer": "Telemetry is currently unavailable.",
                    "citation_ids": [],
                    "insufficient_evidence": True,
                    "follow_up_suggestions": [],
                }
            )
        ]
    )
    req = AssistantChatRequest(conversationId="conv-3", question="Show recent application errors.")
    resp, _state = asyncio.run(
        run_assistant_graph(
            request=req,
            provider=provider,
            settings=settings,
            request_id="req-chat-down",
            mcp_client=broken,
            mcp_scope=SCOPE,
        )
    )
    assert resp.success is True
    assert resp.insufficientEvidence is True


def test_follow_up_intent_skips_mcp_and_preserves_history_verbatim() -> None:
    assert (
        classify_intent_deterministic(
            "Which service were we discussing, which port does it use, and what command "
            "did you previously recommend to restore it?",
            None,
        )
        == "FOLLOW_UP"
    )
    settings = Settings(ai_enabled=True, ai_mcp_enabled=True, ai_mcp_max_tool_calls_per_run=4)
    gateway = FakeGateway()
    mcp_client = TracePilotMcpClient(gateway=gateway, tool_timeout_seconds=2.0, max_tool_calls=4)
    provider = MockProvider(
        [
            json.dumps(
                {
                    "answer": "Orders API on port 4200. Recovery command: `npm run demo:healthy`.",
                    "citation_ids": [],
                    "insufficient_evidence": False,
                    "follow_up_suggestions": [],
                }
            )
        ]
    )
    req = AssistantChatRequest(
        conversationId="conv-followup",
        question=(
            "Which service were we discussing, which port does it use, and what command "
            "did you previously recommend to restore it?"
        ),
        history=[
            ChatHistoryItem(
                role="ASSISTANT",
                content="Service: Orders API\nPort: 4200\nRecovery command: npm run demo:healthy",
            )
        ],
    )
    resp, _state = asyncio.run(
        run_assistant_graph(
            request=req,
            provider=provider,
            settings=settings,
            request_id="req-followup",
            mcp_client=mcp_client,
            mcp_scope=SCOPE,
        )
    )
    assert resp.intent == "FOLLOW_UP"
    assert gateway.calls == []
    assert "npm run demo:healthy" in provider.prompts[0]
    assert "4200" in provider.prompts[0]
    assert "FOLLOW-UP / CLARIFICATION" in provider.prompts[0]
