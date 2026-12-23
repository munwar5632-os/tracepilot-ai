from __future__ import annotations

import hmac
import re
import uuid

from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.graph.assistant_workflow import run_assistant_graph
from app.mcp.client import TracePilotMcpClient
from app.mcp.gateway import InternalMcpGateway
from app.mcp.schemas import McpScope
from app.providers.base import LLMProvider, ProviderError
from app.providers.ollama import OllamaProvider
from app.schemas.assistant import AssistantChatRequest

router = APIRouter(prefix="/api/v1/assistant", tags=["assistant"])
_UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)


def _error(code: str, message: str, status_code: int, request_id: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "success": False,
            "error": {"code": code, "message": message, "requestId": request_id},
            "requestId": request_id,
        },
    )


def _get_provider(request: Request, settings: Settings = Depends(get_settings)) -> LLMProvider:  # noqa: B008
    existing = getattr(request.app.state, "llm_provider", None)
    if existing is not None:
        return existing  # type: ignore[no-any-return]
    return OllamaProvider(
        base_url=settings.ollama_base_url,
        model=settings.ollama_model,
        max_concurrent=settings.ai_max_concurrent_requests,
    )


@router.post("/chat")
async def chat(
    request: Request,
    x_internal_service_token: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
    x_project_id: str | None = Header(default=None),
    x_environment_id: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),  # noqa: B008
    provider: LLMProvider = Depends(_get_provider),  # noqa: B008
) -> JSONResponse:
    request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
    configured_key = settings.ai_internal_api_key.strip()
    supplied = (x_internal_service_token or "").strip()
    if not configured_key or not supplied or not hmac.compare_digest(supplied, configured_key):
        return _error("INTERNAL_AUTH_FAILED", "Invalid or missing internal token.", 401, request_id)

    if not settings.ai_enabled:
        return _error("AI_DISABLED", "Local AI service is disabled.", 503, request_id)

    try:
        raw_body = await request.json()
        chat_request = AssistantChatRequest.model_validate(raw_body)
    except (ValueError, ValidationError) as exc:
        return _error(
            "INVALID_INPUT", f"Invalid chat payload: {type(exc).__name__}.", 400, request_id
        )

    mcp_scope: McpScope | None = None
    if x_workspace_id and x_project_id and x_environment_id:
        w, p, e = x_workspace_id.strip(), x_project_id.strip(), x_environment_id.strip()
        if _UUID_RE.match(w) and _UUID_RE.match(p) and _UUID_RE.match(e):
            mcp_scope = McpScope(
                workspace_id=w, project_id=p, environment_id=e, request_id=request_id
            )

    mcp_client: TracePilotMcpClient | None = None
    if settings.ai_mcp_enabled and mcp_scope is not None:
        mcp_client = TracePilotMcpClient(
            gateway=InternalMcpGateway(
                api_base_url=settings.api_base_url,
                internal_api_key=configured_key,
            ),
            tool_timeout_seconds=settings.ai_mcp_tool_timeout_seconds,
            max_tool_calls=settings.ai_mcp_max_tool_calls_per_run,
        )

    try:
        response, _state = await run_assistant_graph(
            request=chat_request,
            provider=provider,
            settings=settings,
            request_id=request_id,
            mcp_client=mcp_client,
            mcp_scope=mcp_scope,
        )
        return JSONResponse(status_code=200, content=response.model_dump())
    except ProviderError as err:
        return _error(err.code, err.message, err.status_code, request_id)
