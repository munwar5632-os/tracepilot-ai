from __future__ import annotations

import logging
from typing import Literal

from langgraph.graph import END, START, StateGraph

from app.core.config import Settings
from app.graph.nodes import (
    finalize_response_node,
    load_knowledge_snapshot_node,
    make_analyze_with_llm_node,
    make_enrich_with_mcp_node,
    prepare_context_node,
    prepare_retry_node,
    validate_evidence_node,
    validate_output_node,
    verify_citations_node,
)
from app.graph.state import InvestigationGraphState
from app.mcp.client import TracePilotMcpClient
from app.mcp.schemas import McpScope
from app.providers.base import LLMProvider, ProviderError
from app.schemas.investigation import AnalyzeResponse, IncidentEvidencePacket

logger = logging.getLogger("tracepilot.investigations.graph")

WORKFLOW_VERSION = "lg-v1.1.0"
DEFAULT_RECURSION_LIMIT = 16


def _route_after_evidence(
    state: InvestigationGraphState,
) -> Literal["load_knowledge_snapshot", "end"]:
    return "end" if state.get("error_code") else "load_knowledge_snapshot"


def _route_after_llm(state: InvestigationGraphState) -> Literal["validate_output", "end"]:
    return "end" if state.get("error_code") else "validate_output"


def _can_retry(state: InvestigationGraphState) -> bool:
    return bool(state.get("recoverable")) and state.get("retries", 0) < state.get("max_retries", 1)


def _route_after_validate_output(
    state: InvestigationGraphState,
) -> Literal["verify_citations", "prepare_retry", "end"]:
    if not state.get("error_code"):
        return "verify_citations"
    if _can_retry(state):
        return "prepare_retry"
    return "end"


def _route_after_verify_citations(
    state: InvestigationGraphState,
) -> Literal["finalize_response", "prepare_retry", "end"]:
    if not state.get("error_code"):
        return "finalize_response"
    if _can_retry(state):
        return "prepare_retry"
    return "end"


def build_investigation_graph(
    provider: LLMProvider,
    mcp_client: TracePilotMcpClient | None = None,
):
    """Build and compile the bounded LangGraph incident investigation workflow."""
    graph = StateGraph(InvestigationGraphState)

    graph.add_node("validate_evidence", validate_evidence_node)
    graph.add_node("load_knowledge_snapshot", load_knowledge_snapshot_node)
    graph.add_node("enrich_with_mcp", make_enrich_with_mcp_node(mcp_client))
    graph.add_node("prepare_context", prepare_context_node)
    graph.add_node("analyze_with_llm", make_analyze_with_llm_node(provider))
    graph.add_node("validate_output", validate_output_node)
    graph.add_node("verify_citations", verify_citations_node)
    graph.add_node("prepare_retry", prepare_retry_node)
    graph.add_node("finalize_response", finalize_response_node)

    graph.add_edge(START, "validate_evidence")
    graph.add_conditional_edges(
        "validate_evidence",
        _route_after_evidence,
        {"load_knowledge_snapshot": "load_knowledge_snapshot", "end": END},
    )
    graph.add_edge("load_knowledge_snapshot", "enrich_with_mcp")
    graph.add_edge("enrich_with_mcp", "prepare_context")
    graph.add_edge("prepare_context", "analyze_with_llm")
    graph.add_conditional_edges(
        "analyze_with_llm",
        _route_after_llm,
        {"validate_output": "validate_output", "end": END},
    )
    graph.add_conditional_edges(
        "validate_output",
        _route_after_validate_output,
        {
            "verify_citations": "verify_citations",
            "prepare_retry": "prepare_retry",
            "end": END,
        },
    )
    graph.add_conditional_edges(
        "verify_citations",
        _route_after_verify_citations,
        {
            "finalize_response": "finalize_response",
            "prepare_retry": "prepare_retry",
            "end": END,
        },
    )
    graph.add_edge("prepare_retry", "analyze_with_llm")
    graph.add_edge("finalize_response", END)

    return graph.compile()


async def run_investigation_graph(
    *,
    packet: IncidentEvidencePacket,
    provider: LLMProvider,
    settings: Settings,
    request_id: str,
    mcp_client: TracePilotMcpClient | None = None,
    mcp_scope: McpScope | None = None,
) -> tuple[AnalyzeResponse, InvestigationGraphState]:
    """Execute the LangGraph workflow and return the API response plus final state."""
    compiled = build_investigation_graph(provider, mcp_client=mcp_client)
    initial_state: InvestigationGraphState = {
        "packet": packet,
        "request_id": request_id,
        "max_retries": 1,
        "max_evidence_chars": settings.ai_max_evidence_chars,
        "temperature": settings.ai_temperature,
        "context_window": settings.ai_context_window,
        "max_output_tokens": settings.ai_max_output_tokens,
        "timeout_seconds": settings.ai_request_timeout_seconds,
        "mcp_scope": mcp_scope,
        "mcp_max_tool_calls": settings.ai_mcp_max_tool_calls_per_run,
        "mcp_context_json": "[]",
        "mcp_tool_summaries": [],
        "retries": 0,
        "llm_duration_ms": 0,
        "node_timings": [],
        "recoverable": False,
        "error_code": None,
        "error_message": None,
        "error_status_code": None,
    }

    final_state: InvestigationGraphState = await compiled.ainvoke(
        initial_state,
        config={"recursion_limit": DEFAULT_RECURSION_LIMIT},
    )

    response = final_state.get("response")
    if response is not None:
        return response, final_state

    error_code = final_state.get("error_code") or "INVALID_MODEL_OUTPUT"
    error_message = final_state.get("error_message") or "Investigation workflow failed."
    status_code = final_state.get("error_status_code") or 502
    logger.warning(
        "LangGraph investigation workflow failed",
        extra={
            "request_id": request_id,
            "error_code": error_code,
            "retries": final_state.get("retries", 0),
            "node_timings": final_state.get("node_timings", []),
        },
    )
    raise ProviderError(error_code, error_message, status_code=status_code)
