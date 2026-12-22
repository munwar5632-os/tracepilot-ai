from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


class ProviderError(Exception):
    """Typed provider failure carrying a stable API error code."""

    def __init__(self, code: str, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True)
class ProviderGenerationResult:
    raw_text: str
    provider: str
    model: str
    duration_ms: int
    prompt_tokens: int | None
    output_tokens: int | None


class LLMProvider(Protocol):
    name: str
    model: str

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
    ) -> ProviderGenerationResult: ...
