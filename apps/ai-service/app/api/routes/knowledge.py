import asyncio
import hmac
import logging
from functools import lru_cache
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.knowledge.embedding import DIMENSIONS, MODEL, SentenceTransformerProvider

logger = logging.getLogger("tracepilot.knowledge")

router = APIRouter(prefix="/api/v1/knowledge", tags=["knowledge"])


@lru_cache(maxsize=1)
def provider():
    return SentenceTransformerProvider(get_settings().embedding_batch_size)


def authorize(token: str | None):
    key = get_settings().ai_internal_api_key.strip()
    if not key or not token or not hmac.compare_digest(key, token):
        raise HTTPException(401, "Internal authentication failed")


class IndexRequest(BaseModel):
    text: Annotated[str, Field(min_length=1, max_length=60000)]


class QueryRequest(BaseModel):
    text: Annotated[str, Field(min_length=1, max_length=1000)]


@router.get("/ready")
async def readiness(x_internal_service_token: str | None = Header(default=None)):
    authorize(x_internal_service_token)
    try:
        model = await asyncio.to_thread(provider().model)
        return {
            "ready": True,
            "model": MODEL,
            "dimensions": DIMENSIONS,
            "maxSequenceLength": model.max_seq_length,
            "device": "cpu",
        }
    except Exception as exc:
        logger.warning("Embedding initialization failed: %s", type(exc).__name__)
        raise HTTPException(503, "Embedding model unavailable") from exc


@router.post("/index")
async def index(body: IndexRequest, x_internal_service_token: str | None = Header(default=None)):
    authorize(x_internal_service_token)
    cfg = get_settings()
    try:
        chunks = await asyncio.to_thread(
            provider().index, body.text, cfg.embedding_chunk_tokens, cfg.embedding_overlap_tokens
        )
        return {"model": MODEL, "dimensions": DIMENSIONS, "chunks": chunks}
    except ValueError as exc:
        raise HTTPException(422, "Document indexing validation failed") from exc
    except Exception as exc:
        raise HTTPException(503, "Embedding inference unavailable") from exc


@router.post("/embed")
async def embed(body: QueryRequest, x_internal_service_token: str | None = Header(default=None)):
    authorize(x_internal_service_token)
    try:
        vectors = await asyncio.to_thread(provider().encode, [body.text])
        return {"model": MODEL, "dimensions": DIMENSIONS, "embedding": vectors[0]}
    except ValueError as exc:
        raise HTTPException(422, "Query exceeds embedding limits") from exc
    except Exception as exc:
        raise HTTPException(503, "Embedding inference unavailable") from exc
