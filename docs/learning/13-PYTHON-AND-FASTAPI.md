# 13 — Python & FastAPI AI Service

## What It Is

`apps/ai-service` is an isolated **Python 3.12 + FastAPI** microservice managed exclusively by **`uv`** (`pyproject.toml` + `uv.lock`). It owns LLM inference, CPU embeddings, LangGraph orchestration, and the read-only MCP server/client.

*(Documented in `docs/decisions/0004-python-fastapi-langgraph-ai-service.md`.)*

---

## Why a Separate Python Service?

The richest open-source AI ecosystem—**PyTorch, Sentence Transformers, LangGraph, and the official Python MCP SDK**—lives in Python. Isolating it behind authenticated internal HTTP endpoints lets the Node.js API stay fast and strictly typed while giving Python native access to ML libraries.

**Critical constraint:** The AI service **never mutates PostgreSQL operational tables directly**. It reads workspace-scoped telemetry exclusively through authenticated internal API/MCP endpoints using `INTERNAL_SERVICE_TOKEN`.

---

## Actual Code Excerpt: FastAPI Lifespan & Safe Optional Warmup

From [apps/ai-service/app/main.py](file:///D:/TracePilot%20AI/apps/ai-service/app/main.py#L23-L55):

```python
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
```

**Explanation:**
- **`trust_env = not is_loopback_url(...)`** prevents system HTTP proxies from hijacking `127.0.0.1:11434` Ollama calls on Windows!
- **`asyncio.to_thread(...)`** offloads blocking CPU PyTorch embedding work off the async event loop so `/healthz` keeps responding in milliseconds.
- **`finally: await client.aclose()`** cleanly releases sockets on shutdown.
- *(Note: reading `main.py` during Phase 15 hardening caught a broken import `app.knowledge.embeddings.embed_texts`, which we fixed to `app.api.routes.knowledge.provider().encode`!)*

---

## Pydantic v2 Validation & Constant-Time Auth

In [apps/ai-service/app/api/routes/knowledge.py](file:///D:/TracePilot%20AI/apps/ai-service/app/api/routes/knowledge.py#L22-L26):
```python
def authorize(token: str | None):
    key = get_settings().ai_internal_api_key.strip()
    if not key or not token or not hmac.compare_digest(key, token):
        raise HTTPException(401, "Internal authentication failed")
```
`hmac.compare_digest` prevents timing side-channel attacks on internal service tokens.

---

## What Happens When FastAPI Fails?

Because AI is optional, Express catches timeouts/connection errors and marks the investigation/chat message cleanly as failed/unavailable while monitoring keeps running at 100%.

---

## Common Mistakes

1. **Running CPU-heavy `model.encode()` directly inside an `async def` route** without `asyncio.to_thread()`, freezing the entire FastAPI server for 18+ seconds during cold load.
2. **Using host Python 3.14 instead of `uv`'s pinned Python 3.12**, breaking PyTorch/ML wheels.
3. **Comparing secrets with `==` instead of `hmac.compare_digest`.**

---

## Practical Exercises

1. Run `npm run lint:ai` and `npm run test:ai` to execute Ruff and Pytest inside the `uv` Python 3.12 environment.
2. Open `http://127.0.0.1:8101/docs` while `dev:ai` is running and inspect the OpenAPI schema generated automatically by FastAPI + Pydantic v2.
3. Inspect `apps/ai-service/pyproject.toml` to verify `requires-python = ">=3.12,<3.13"`.

---

## Interview Questions & Answers

- **Beginner:** *Why use FastAPI instead of Flask for an AI microservice?*  
  **Answer:** Native `async/await` support for concurrent HTTP/Ollama/MCP I/O, built-in Pydantic v2 runtime validation, and automatic OpenAPI docs.
- **Intermediate:** *What does `asyncio.to_thread()` solve in Python async servers?*  
  **Answer:** Python's event loop is single-threaded; synchronous CPU work (like PyTorch inference) blocks every other request unless offloaded to a worker thread.
- **Advanced:** *How do you keep a Python AI service from becoming a security backdoor to your database?*  
  **Answer:** Give it zero PostgreSQL credentials, authenticate every call with `INTERNAL_SERVICE_TOKEN` via constant-time comparison, and force all data reads through tenant-scoped read-only internal API/MCP endpoints.
