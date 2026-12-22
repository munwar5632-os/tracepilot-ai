from __future__ import annotations

import time
from datetime import UTC, datetime
from typing import Literal
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.core.config import Settings, get_settings

router = APIRouter(tags=["health"])

STARTED_AT = time.monotonic()


class LivenessResponse(BaseModel):
    service: str
    status: Literal["ok"]
    environment: str
    timestamp: str
    uptimeSeconds: float


class OptionalDependencyStatus(BaseModel):
    status: Literal["up", "unavailable", "disabled"]
    state: Literal[
        "ai_disabled",
        "ollama_unavailable",
        "model_missing",
        "model_ready",
    ] = "ollama_unavailable"
    required: bool = False
    latencyMs: int
    provider: str = "ollama"
    model: str | None = None
    modelInstalled: bool | None = None
    message: str | None = None


class ReadinessDependencies(BaseModel):
    runtime: Literal["up"]
    ollama: OptionalDependencyStatus


class ReadinessResponse(BaseModel):
    service: str
    status: Literal["ok"]
    environment: str
    timestamp: str
    uptimeSeconds: float
    dependencies: ReadinessDependencies


def _uptime_seconds() -> float:
    return round(max(0.0, time.monotonic() - STARTED_AT), 2)


def _is_loopback_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host in {"127.0.0.1", "localhost", "::1"}


async def check_ollama(settings: Settings) -> OptionalDependencyStatus:
    if not settings.ai_enabled:
        return OptionalDependencyStatus(
            status="disabled",
            state="ai_disabled",
            required=False,
            latencyMs=0,
            provider=settings.ai_provider,
            model=settings.ollama_model,
            modelInstalled=None,
            message="AI investigation is disabled by configuration.",
        )

    start = time.perf_counter()
    url = f"{settings.ollama_base_url.rstrip('/')}/api/tags"
    # Bypass HTTP(S)_PROXY env vars for local loopback Ollama so proxies cannot break local probes.
    trust_env = not _is_loopback_url(url)
    try:
        async with httpx.AsyncClient(
            timeout=settings.ollama_check_timeout_sec,
            trust_env=trust_env,
        ) as client:
            response = await client.get(url)
        latency_ms = round((time.perf_counter() - start) * 1000)

        if response.status_code != 200:
            return OptionalDependencyStatus(
                status="unavailable",
                state="ollama_unavailable",
                required=False,
                latencyMs=latency_ms,
                provider=settings.ai_provider,
                model=settings.ollama_model,
                message=f"Ollama returned HTTP {response.status_code}",
            )

        data = response.json()
        raw_models = data.get("models", []) if isinstance(data, dict) else []
        names = [
            m.get("name", "")
            for m in raw_models
            if isinstance(m, dict) and isinstance(m.get("name"), str)
        ]
        installed = any(
            name == settings.ollama_model or name.startswith(f"{settings.ollama_model}:")
            for name in names
        )

        return OptionalDependencyStatus(
            status="up",
            state="model_ready" if installed else "model_missing",
            required=False,
            latencyMs=latency_ms,
            provider=settings.ai_provider,
            model=settings.ollama_model,
            modelInstalled=installed,
            message=None if installed else f"Model '{settings.ollama_model}' not found in tags",
        )
    except (httpx.HTTPError, ValueError):
        latency_ms = round((time.perf_counter() - start) * 1000)
        return OptionalDependencyStatus(
            status="unavailable",
            state="ollama_unavailable",
            required=False,
            latencyMs=latency_ms,
            provider=settings.ai_provider,
            model=settings.ollama_model,
            message="Ollama unreachable (optional)",
        )


@router.get("/healthz", response_model=LivenessResponse)
async def liveness(settings: Settings = Depends(get_settings)) -> LivenessResponse:  # noqa: B008
    return LivenessResponse(
        service=settings.ai_service_name,
        status="ok",
        environment=settings.ai_environment,
        timestamp=datetime.now(UTC).isoformat(),
        uptimeSeconds=_uptime_seconds(),
    )


@router.get("/readyz", response_model=ReadinessResponse)
async def readiness(settings: Settings = Depends(get_settings)) -> ReadinessResponse:  # noqa: B008
    ollama = await check_ollama(settings)
    return ReadinessResponse(
        service=settings.ai_service_name,
        status="ok",
        environment=settings.ai_environment,
        timestamp=datetime.now(UTC).isoformat(),
        uptimeSeconds=_uptime_seconds(),
        dependencies=ReadinessDependencies(
            runtime="up",
            ollama=ollama,
        ),
    )
