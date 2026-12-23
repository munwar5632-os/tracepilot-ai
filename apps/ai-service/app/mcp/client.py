from __future__ import annotations

import asyncio
import json
import time
from typing import Any

from mcp.shared.memory import create_connected_server_and_client_session

from app.mcp.gateway import McpGateway
from app.mcp.schemas import McpScope, McpToolExecutionSummary
from app.mcp.server import create_readonly_mcp_server
from app.schemas.investigation import IncidentEvidencePacket


def select_deterministic_tools(
    packet: IncidentEvidencePacket,
    *,
    max_tool_calls: int,
) -> list[tuple[str, dict[str, Any]]]:
    """
    Deterministically select bounded read-only MCP calls based on the incident packet.

    Avoids relying on unrestricted tool-calling from small local models like qwen3:4b.
    """
    if max_tool_calls <= 0:
        return []

    plan: list[tuple[str, dict[str, Any]]] = [
        ("get_incident_details", {"incidentId": packet.incidentId}),
        ("list_previous_investigations", {"incidentId": packet.incidentId, "limit": 3}),
    ]

    missing_lower = " ".join(packet.missingTelemetry).lower()
    log_items = [item for item in packet.items if item.type in ("LOG_ERROR", "LOG_WARN")]
    health_items = [item for item in packet.items if item.type == "HEALTH_CHECK"]

    if "log" in missing_lower or len(log_items) < 2:
        args: dict[str, Any] = {"levels": ["ERROR", "FATAL"], "limit": 10}
        if packet.windowStart:
            args["from_ts"] = packet.windowStart
        if packet.windowEnd:
            args["to_ts"] = packet.windowEnd
        plan.append(("search_logs", args))

    if "metric" in missing_lower:
        args = {"limit": 10}
        if packet.windowStart:
            args["from_ts"] = packet.windowStart
        if packet.windowEnd:
            args["to_ts"] = packet.windowEnd
        plan.append(("get_metrics", args))

    if not health_items:
        plan.append(("list_services", {"limit": 10}))

    return plan[:max_tool_calls]


class TracePilotMcpClient:
    """Official MCP ClientSession runner using in-process memory transport."""

    def __init__(
        self,
        *,
        gateway: McpGateway,
        tool_timeout_seconds: float = 5.0,
        max_tool_calls: int = 4,
    ) -> None:
        self._gateway = gateway
        self._tool_timeout_seconds = tool_timeout_seconds
        self._max_tool_calls = max_tool_calls

    async def discover_tools(self, scope: McpScope) -> list[str]:
        server = create_readonly_mcp_server(
            scope=scope,
            gateway=self._gateway,
            tool_timeout_seconds=self._tool_timeout_seconds,
        )
        async with create_connected_server_and_client_session(server._mcp_server) as session:
            await session.initialize()
            result = await session.list_tools()
            return [tool.name for tool in result.tools]

    async def execute_plan(
        self,
        scope: McpScope,
        calls: list[tuple[str, dict[str, Any]]],
    ) -> tuple[list[dict[str, Any]], list[McpToolExecutionSummary]]:
        bounded = calls[: self._max_tool_calls]
        if not bounded:
            return [], []

        server = create_readonly_mcp_server(
            scope=scope,
            gateway=self._gateway,
            tool_timeout_seconds=self._tool_timeout_seconds,
        )
        results: list[dict[str, Any]] = []
        summaries: list[McpToolExecutionSummary] = []

        async with create_connected_server_and_client_session(server._mcp_server) as session:
            await session.initialize()
            discovered = await session.list_tools()
            schemas_by_tool: dict[str, set[str]] = {
                t.name: set(((t.inputSchema or {}).get("properties") or {}).keys())
                for t in discovered.tools
            }
            for tool_name, arguments in bounded:
                started = time.perf_counter()
                allowed_keys = schemas_by_tool.get(tool_name)
                if allowed_keys is None or not set(arguments.keys()).issubset(allowed_keys):
                    duration_ms = max(0, int((time.perf_counter() - started) * 1000))
                    summaries.append(
                        McpToolExecutionSummary(
                            tool=tool_name,
                            status="ERROR",
                            durationMs=duration_ms,
                            errorCode="INVALID_TOOL_ARGUMENTS",
                        )
                    )
                    continue
                try:
                    call_res = await asyncio.wait_for(
                        session.call_tool(tool_name, arguments),
                        timeout=self._tool_timeout_seconds + 0.5,
                    )
                    duration_ms = max(0, int((time.perf_counter() - started) * 1000))
                    raw_text = ""
                    if call_res.content:
                        first = call_res.content[0]
                        raw_text = getattr(first, "text", "") or ""
                    if call_res.isError:
                        summaries.append(
                            McpToolExecutionSummary(
                                tool=tool_name,
                                status="ERROR",
                                durationMs=duration_ms,
                                errorCode="MCP_TOOL_ERROR",
                            )
                        )
                        continue
                    parsed: Any = {}
                    if raw_text:
                        try:
                            parsed = json.loads(raw_text)
                        except ValueError:
                            parsed = {"text": raw_text[:500]}
                    results.append({"tool": tool_name, "data": parsed})
                    summaries.append(
                        McpToolExecutionSummary(
                            tool=tool_name,
                            status="OK",
                            durationMs=duration_ms,
                            resultChars=len(raw_text),
                        )
                    )
                except TimeoutError:
                    duration_ms = max(0, int((time.perf_counter() - started) * 1000))
                    summaries.append(
                        McpToolExecutionSummary(
                            tool=tool_name,
                            status="TIMEOUT",
                            durationMs=duration_ms,
                            errorCode="MCP_TOOL_TIMEOUT",
                        )
                    )
                except Exception:
                    duration_ms = max(0, int((time.perf_counter() - started) * 1000))
                    summaries.append(
                        McpToolExecutionSummary(
                            tool=tool_name,
                            status="ERROR",
                            durationMs=duration_ms,
                            errorCode="MCP_CLIENT_ERROR",
                        )
                    )

        return results, summaries
