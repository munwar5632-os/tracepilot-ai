from __future__ import annotations

import hmac
import uuid

from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.providers.base import LLMProvider, ProviderError
from app.providers.ollama import OllamaProvider
from app.schemas.investigation import IncidentEvidencePacket
from app.services.investigation_service import analyze_incident

router = APIRouter(prefix="/api/v1/investigations", tags=["investigations"])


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

    try:
        result = await analyze_incident(
            packet=packet,
            provider=provider,
            settings=settings,
            request_id=request_id,
        )
        return JSONResponse(status_code=200, content=result.model_dump())
    except ProviderError as err:
        return _error_response(err.code, err.message, err.status_code, request_id)
