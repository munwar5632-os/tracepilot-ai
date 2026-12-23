from __future__ import annotations

import hmac
import re
import uuid

from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.mcp.client import TracePilotMcpClient
from app.mcp.gateway import InternalMcpGateway
from app.mcp.schemas import McpScope
from app.providers.base import LLMProvider, ProviderError
from app.providers.ollama import OllamaProvider
from app.schemas.investigation import IncidentEvidencePacket
from app.services.investigation_service import analyze_incident

router = APIRouter(prefix="/api/v1/investigations", tags=["investigations"])
_UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)


def _extract_mcp_scope(
    workspace_id: str | None,
    project_id: str | None,
    environment_id: str | None,
    request_id: str,
) -> McpScope | None:
    if not (workspace_id and project_id and environment_id):
        return None
    w, p, e = workspace_id.strip(), project_id.strip(), environment_id.strip()
    if not (_UUID_RE.match(w) and _UUID_RE.match(p) and _UUID_RE.match(e)):
        return None
    return McpScope(workspace_id=w, project_id=p, environment_id=e, request_id=request_id)


def _error_response(code: str, message: str, status_code: int, request_id: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "success": False,
            "error": {
                "code": code,
                "message": message,
                "requestId": request_id,
            },
            "requestId": request_id,
        },
    )


def get_provider(request: Request, settings: Settings = Depends(get_settings)) -> LLMProvider:  # noqa: B008
    existing = getattr(request.app.state, "llm_provider", None)
    if existing is not None:
        return existing  # type: ignore[no-any-return]
    return OllamaProvider(
        base_url=settings.ollama_base_url,
        model=settings.ollama_model,
        max_concurrent=settings.ai_max_concurrent_requests,
    )


@router.post("/analyze")
async def analyze(
    request: Request,
    x_internal_service_token: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
    x_project_id: str | None = Header(default=None),
    x_environment_id: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),  # noqa: B008
    provider: LLMProvider = Depends(get_provider),  # noqa: B008
) -> JSONResponse:
    request_id = request.headers.get("x-request-id") or str(uuid.uuid4())

    configured_key = settings.ai_internal_api_key.strip()
    supplied = (x_internal_service_token or "").strip()
    if not configured_key or not supplied or not hmac.compare_digest(supplied, configured_key):
        return _error_response(
            "INTERNAL_AUTH_FAILED",
            "Invalid or missing internal service token.",
            401,
            request_id,
        )

    if not settings.ai_enabled:
        return _error_response(
            "AI_DISABLED",
            "Local AI investigation is disabled by configuration.",
            503,
            request_id,
        )

    try:
        raw_body = await request.json()
        packet = IncidentEvidencePacket.model_validate(raw_body)
    except (ValueError, ValidationError) as exc:
        return _error_response(
            "INVALID_EVIDENCE",
            f"Invalid incident evidence contract: {type(exc).__name__}.",
            400,
            request_id,
        )

    mcp_scope = _extract_mcp_scope(x_workspace_id, x_project_id, x_environment_id, request_id)
    mcp_client: TracePilotMcpClient | None = None
    if settings.ai_mcp_enabled and mcp_scope is not None:
        gateway = InternalMcpGateway(
            api_base_url=settings.api_base_url,
            internal_api_key=configured_key,
        )
        mcp_client = TracePilotMcpClient(
            gateway=gateway,
            tool_timeout_seconds=settings.ai_mcp_tool_timeout_seconds,
            max_tool_calls=settings.ai_mcp_max_tool_calls_per_run,
        )

    try:
        result = await analyze_incident(
            packet=packet,
            provider=provider,
            settings=settings,
            request_id=request_id,
            mcp_client=mcp_client,
            mcp_scope=mcp_scope,
        )
        return JSONResponse(status_code=200, content=result.model_dump())
    except ProviderError as err:
        return _error_response(err.code, err.message, err.status_code, request_id)
