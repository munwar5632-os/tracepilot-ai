from __future__ import annotations

from typing import Literal, TypedDict

from app.mcp.schemas import McpScope, McpToolExecutionSummary
from app.schemas.investigation import (
    AnalyzeResponse,
    EvidenceItem,
    IncidentEvidencePacket,
    InvestigationResult,
    RunbookSource,
)


class NodeTiming(TypedDict, total=False):
    node: str
    durationMs: int
    status: Literal["OK", "RETRY", "FAILED"]
    errorCode: str


class InvestigationGraphState(TypedDict, total=False):
    # Immutable request inputs
    packet: IncidentEvidencePacket
    request_id: str
    max_retries: int
    max_evidence_chars: int
    temperature: float
    context_window: int
    max_output_tokens: int
    timeout_seconds: float

    # Validated evidence & knowledge snapshot
    evidence_items: list[EvidenceItem]
    allowed_evidence_ids: list[str]
    evidence_truncated: bool
    knowledge_status: Literal["RETRIEVED", "NO_MATCH", "UNAVAILABLE"]
    runbook_sources: list[RunbookSource]
    allowed_runbook_ids: list[str]
    sanitized_runbooks_json: str

    # Bounded read-only MCP enrichment (Phase 11)
    mcp_scope: McpScope | None
    mcp_max_tool_calls: int
    mcp_context_json: str
    mcp_tool_summaries: list[McpToolExecutionSummary]

    # Prompt & LLM generation
    system_prompt: str
    base_user_prompt: str
    current_user_prompt: str
    json_schema: dict[str, object]
    raw_text: str
    provider_name: str
    model_name: str
    prompt_tokens: int | None
    output_tokens: int | None
    llm_duration_ms: int

    # Validation, citation verification & bounded retry state
    parsed_result: InvestigationResult | None
    validated_result: InvestigationResult | None
    retries: int
    error_code: str | None
    error_message: str | None
    error_status_code: int | None
    recoverable: bool

    # Observability & final response
    node_timings: list[NodeTiming]
    workflow_status: Literal["COMPLETED", "FAILED"]
    response: AnalyzeResponse | None
