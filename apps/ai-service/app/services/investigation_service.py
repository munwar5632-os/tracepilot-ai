from __future__ import annotations

from app.core.config import Settings
from app.graph import run_investigation_graph
from app.graph.nodes import parse_investigation_output, validate_evidence_references
from app.mcp.client import TracePilotMcpClient
from app.mcp.schemas import McpScope
from app.providers.base import LLMProvider, ProviderError
from app.schemas.investigation import AnalyzeResponse, IncidentEvidencePacket


def parse_and_validate_result(
    raw_text: str, allowed_ids: set[str], runbook_ids: set[str] | None = None
):
    result = parse_investigation_output(raw_text)
    validate_evidence_references(result, allowed_ids, runbook_ids)
    return result


async def analyze_incident(
    *,
    packet: IncidentEvidencePacket,
    provider: LLMProvider,
    settings: Settings,
    request_id: str,
    mcp_client: TracePilotMcpClient | None = None,
    mcp_scope: McpScope | None = None,
) -> AnalyzeResponse:
    if not settings.ai_enabled:
        raise ProviderError(
            "AI_DISABLED",
            "Local AI investigation is disabled by configuration.",
            status_code=503,
        )

    response, _state = await run_investigation_graph(
        packet=packet,
        provider=provider,
        settings=settings,
        request_id=request_id,
        mcp_client=mcp_client,
        mcp_scope=mcp_scope,
    )
    return response


__all__ = ["analyze_incident", "parse_and_validate_result", "validate_evidence_references"]
