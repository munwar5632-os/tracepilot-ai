from __future__ import annotations

import json
from typing import Any

from mcp.server.fastmcp import FastMCP
from mcp.types import ToolAnnotations
from pydantic import ValidationError

from app.mcp.gateway import McpGateway, McpGatewayError, sanitize_mcp_payload
from app.mcp.schemas import (
    CheckOutcome,
    GetIncidentDetailsArgs,
    GetMetricsArgs,
    GetServiceHealthHistoryArgs,
    ListPreviousInvestigationsArgs,
    ListServicesArgs,
    LogLevel,
    McpScope,
    SearchKnowledgeBaseArgs,
    SearchLogsArgs,
    SearchMode,
    ServiceStatus,
)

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


def _encode_error(code: str, message: str) -> str:
    return json.dumps({"error": {"code": code, "message": message}}, ensure_ascii=False)


def create_readonly_mcp_server(
    *,
    scope: McpScope,
    gateway: McpGateway,
    tool_timeout_seconds: float = 5.0,
) -> FastMCP:
    """
    Create an official FastMCP server exposing read-only TracePilot tools.

    Workspace, project, and environment isolation are strictly bound to ``scope``
    at server creation time and can never be overridden by tool arguments.
    """
    server = FastMCP("tracepilot-readonly-mcp")

    async def _invoke(tool_name: str, model_cls: type[Any], raw_args: dict[str, Any]) -> str:
        try:
            validated = model_cls.model_validate(raw_args)
        except ValidationError as exc:
            raise ValueError(
                f"Invalid arguments for '{tool_name}': {exc.error_count()} validation error(s)."
            ) from exc

        payload = validated.model_dump(by_alias=True, exclude_none=True)
        try:
            data = await gateway.call_tool(scope, tool_name, payload, tool_timeout_seconds)
            return _encode_result(data)
        except McpGatewayError as exc:
            raise RuntimeError(_encode_error(exc.code, exc.message)) from exc

    @server.tool(
        name="list_services",
        description="List authorized monitored services in the active environment (read-only).",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    async def list_services(
        limit: int = 25,
        status: ServiceStatus | None = None,
        search: str | None = None,
    ) -> str:
        return await _invoke(
            "list_services",
            ListServicesArgs,
            {"limit": limit, "status": status, "search": search},
        )

    @server.tool(
        name="get_service_health_history",
        description="Retrieve recent health check results for an authorized service (read-only).",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    async def get_service_health_history(
        serviceId: str,
        from_ts: str | None = None,
        to_ts: str | None = None,
        outcome: CheckOutcome | None = None,
        limit: int = 15,
    ) -> str:
        return await _invoke(
            "get_service_health_history",
            GetServiceHealthHistoryArgs,
            {
                "serviceId": serviceId,
                "from": from_ts,
                "to": to_ts,
                "outcome": outcome,
                "limit": limit,
            },
        )

    @server.tool(
        name="search_logs",
        description="Search structured sanitized application logs (read-only).",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    async def search_logs(
        serviceId: str | None = None,
        levels: list[LogLevel] | None = None,
        search: str | None = None,
        requestId: str | None = None,
        from_ts: str | None = None,
        to_ts: str | None = None,
        limit: int = 15,
    ) -> str:
        return await _invoke(
            "search_logs",
            SearchLogsArgs,
            {
                "serviceId": serviceId,
                "levels": levels,
                "search": search,
                "requestId": requestId,
                "from": from_ts,
                "to": to_ts,
                "limit": limit,
            },
        )

    @server.tool(
        name="get_metrics",
        description="Retrieve application metric intervals for the active environment (read-only).",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    async def get_metrics(
        serviceId: str | None = None,
        instanceId: str | None = None,
        from_ts: str | None = None,
        to_ts: str | None = None,
        limit: int = 15,
    ) -> str:
        return await _invoke(
            "get_metrics",
            GetMetricsArgs,
            {
                "serviceId": serviceId,
                "instanceId": instanceId,
                "from": from_ts,
                "to": to_ts,
                "limit": limit,
            },
        )

    @server.tool(
        name="get_incident_details",
        description="Retrieve incident details and timeline events (read-only).",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    async def get_incident_details(incidentId: str) -> str:
        return await _invoke(
            "get_incident_details",
            GetIncidentDetailsArgs,
            {"incidentId": incidentId},
        )

    @server.tool(
        name="list_previous_investigations",
        description="Retrieve previous completed AI investigations for an incident (read-only).",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    async def list_previous_investigations(incidentId: str, limit: int = 5) -> str:
        return await _invoke(
            "list_previous_investigations",
            ListPreviousInvestigationsArgs,
            {"incidentId": incidentId, "limit": limit},
        )

    @server.tool(
        name="search_knowledge_base",
        description="Search workspace runbooks via existing hybrid/semantic retrieval (read-only).",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    async def search_knowledge_base(
        query: str,
        serviceId: str | None = None,
        mode: SearchMode = "hybrid",
        limit: int = 3,
    ) -> str:
        return await _invoke(
            "search_knowledge_base",
            SearchKnowledgeBaseArgs,
            {"query": query, "serviceId": serviceId, "mode": mode, "limit": limit},
        )

    return server
