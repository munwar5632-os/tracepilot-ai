import logging
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.assistant import router as assistant_router
from app.api.routes.health import router as health_router
from app.api.routes.investigations import router as investigations_router
from app.api.routes.knowledge import router as knowledge_router
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.providers.ollama import OllamaProvider, is_loopback_url


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.ai_log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        trust_env = not is_loopback_url(settings.ollama_base_url)
        client = httpx.AsyncClient(
            timeout=settings.ai_request_timeout_seconds,
            trust_env=trust_env,
        )
        app.state.http_client = client
        app.state.llm_provider = OllamaProvider(
            base_url=settings.ollama_base_url,
            model=settings.ollama_model,
            max_concurrent=settings.ai_max_concurrent_requests,
            client=client,
        )
        if settings.embedding_warmup_on_startup:
            import asyncio

            from app.api.routes.knowledge import provider as embedding_provider

            async def _warmup_embeddings() -> None:
                try:
                    await asyncio.to_thread(embedding_provider().encode, ["warmup"])
                    logging.getLogger("tracepilot.knowledge").info("Embedding warmup completed")
                except Exception as exc:
                    logging.getLogger("tracepilot.knowledge").warning(
                        "Embedding warmup failed: %s", type(exc).__name__
                    )

            asyncio.create_task(_warmup_embeddings())
        try:
            yield
        finally:
            await client.aclose()

    app = FastAPI(
        title="TracePilot AI Service",
        description=(
            "Local-first AI investigation service for TracePilot AI. Provides runtime "
            "liveness/readiness probes and read-only, evidence-grounded incident investigation "
            "backed by local Ollama (qwen3:4b)."
        ),
        version="0.2.0",
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_id_middleware(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
        response = await call_next(request)
        response.headers["x-request-id"] = request_id
        logging.getLogger("tracepilot.http").info(
            "%s %s -> %s",
            request.method,
            request.url.path,
            response.status_code,
            extra={"request_id": request_id},
        )
        return response

    app.include_router(health_router)
    app.include_router(investigations_router)
    app.include_router(knowledge_router)
    app.include_router(assistant_router)
    return app


app = create_app()
