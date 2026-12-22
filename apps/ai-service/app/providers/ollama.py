from __future__ import annotations

import asyncio
import time
from urllib.parse import urlparse

import httpx

from app.providers.base import ProviderError, ProviderGenerationResult


def is_loopback_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host in {"127.0.0.1", "localhost", "::1"}


class OllamaProvider:
    name = "ollama"

    def __init__(
        self,
        *,
        base_url: str,
        model: str,
        max_concurrent: int = 1,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        self._semaphore = asyncio.Semaphore(max(1, max_concurrent))
        self._shared_client = client

    async def generate_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        json_schema: dict[str, object],
        temperature: float,
        context_window: int,
        max_output_tokens: int,
        timeout_seconds: float,
    ) -> ProviderGenerationResult:
        if self._semaphore.locked():
            raise ProviderError(
                "PROVIDER_BUSY",
                "Local AI model is currently busy processing another investigation.",
                status_code=429,
            )

        async with self._semaphore:
            url = f"{self.base_url}/api/chat"
            payload: dict[str, object] = {
                "model": self.model,
                "stream": False,
                # Disable extended reasoning output on Qwen3 models for faster, deterministic JSON.
                "think": False,
                "format": json_schema,
                "options": {
                    "temperature": temperature,
                    "num_ctx": context_window,
                    "num_predict": max_output_tokens,
                },
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
            }

            start = time.perf_counter()
            trust_env = not is_loopback_url(url)
            try:
                async with asyncio.timeout(timeout_seconds):
                    if (
                        self._shared_client is not None
                        and trust_env == self._shared_client.trust_env
                    ):
                        response = await self._shared_client.post(
                            url,
                            json=payload,
                            timeout=timeout_seconds,
                        )
                    else:
                        async with httpx.AsyncClient(
                            timeout=timeout_seconds,
                            trust_env=trust_env,
                        ) as temp_client:
                            response = await temp_client.post(url, json=payload)
            except (httpx.TimeoutException, TimeoutError) as exc:
                raise ProviderError(
                    "PROVIDER_TIMEOUT",
                    f"Ollama inference timed out after {timeout_seconds}s.",
                    status_code=504,
                ) from exc
            except httpx.HTTPError as exc:
                raise ProviderError(
                    "PROVIDER_UNAVAILABLE",
                    "Local Ollama runtime is unreachable.",
                    status_code=503,
                ) from exc

            duration_ms = round((time.perf_counter() - start) * 1000)

            if response.status_code == 404:
                raise ProviderError(
                    "MODEL_NOT_FOUND",
                    f"Configured Ollama model '{self.model}' is not installed.",
                    status_code=503,
                )
            if response.status_code >= 500:
                raise ProviderError(
                    "PROVIDER_UNAVAILABLE",
                    f"Ollama returned HTTP {response.status_code}.",
                    status_code=503,
                )
            if response.status_code != 200:
                raise ProviderError(
                    "INVALID_MODEL_OUTPUT",
                    f"Ollama rejected the request with HTTP {response.status_code}.",
                    status_code=502,
                )

            try:
                body = response.json()
            except ValueError as exc:
                raise ProviderError(
                    "INVALID_MODEL_OUTPUT",
                    "Ollama returned non-JSON HTTP response.",
                    status_code=502,
                ) from exc

            message = body.get("message") if isinstance(body, dict) else None
            raw_content = message.get("content") if isinstance(message, dict) else None
            if not isinstance(raw_content, str) or not raw_content.strip():
                raise ProviderError(
                    "INVALID_MODEL_OUTPUT",
                    "Ollama returned empty assistant content.",
                    status_code=502,
                )

            prompt_tokens_raw = body.get("prompt_eval_count") if isinstance(body, dict) else None
            output_tokens_raw = body.get("eval_count") if isinstance(body, dict) else None
            prompt_tokens = prompt_tokens_raw if isinstance(prompt_tokens_raw, int) else None
            output_tokens = output_tokens_raw if isinstance(output_tokens_raw, int) else None

            return ProviderGenerationResult(
                raw_text=raw_content,
                provider=self.name,
                model=self.model,
                duration_ms=duration_ms,
                prompt_tokens=prompt_tokens,
                output_tokens=output_tokens,
            )
