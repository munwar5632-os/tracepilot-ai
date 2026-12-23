from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve repository root .env safely regardless of current working directory.
ROOT_ENV_FILE = Path(__file__).resolve().parents[4] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_ENV_FILE) if ROOT_ENV_FILE.exists() else None,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ai_service_name: str = "tracepilot-ai-service"
    ai_environment: str = Field(default="development")
    ai_service_host: str = Field(default="127.0.0.1")
    ai_service_port: int = Field(default=8100, ge=1, le=65535)
    ai_log_level: str = Field(default="INFO")

    # Local LLM foundation settings (Phase 8A — conservative defaults for 4 GB VRAM RTX 2050)
    ai_enabled: bool = Field(default=True)
    ai_provider: str = Field(default="ollama")
    ollama_base_url: str = Field(default="http://127.0.0.1:11434")
    ollama_model: str = Field(default="qwen3:4b")
    ollama_check_timeout_sec: float = Field(default=2.0, gt=0.1, le=15.0)
    ai_request_timeout_seconds: float = Field(default=240.0, ge=2.0, le=600.0)
    ai_max_output_tokens: int = Field(default=768, ge=128, le=2048)
    ai_context_window: int = Field(default=4096, ge=1024, le=16384)
    ai_temperature: float = Field(default=0.1, ge=0.0, le=1.0)
    ai_max_concurrent_requests: int = Field(default=1, ge=1, le=4)
    ai_max_evidence_chars: int = Field(default=9000, ge=1000, le=24000)

    # Internal service-to-service authentication token (shared with Express API / worker)
    ai_internal_api_key: str = Field(default="")
    api_base_url: str = Field(default="http://127.0.0.1:4100")

    # Read-only MCP tool execution bounds (Phase 11)
    ai_mcp_enabled: bool = Field(default=True)
    ai_mcp_max_tool_calls_per_run: int = Field(default=4, ge=0, le=8)
    ai_mcp_tool_timeout_seconds: float = Field(default=5.0, ge=0.5, le=30.0)

    embedding_batch_size: int = Field(default=16, ge=1, le=32)
    embedding_chunk_tokens: int = Field(default=200, ge=180, le=220)
    embedding_overlap_tokens: int = Field(default=35, ge=30, le=40)
    embedding_warmup_on_startup: bool = Field(default=False)

    cors_origins: str = Field(default="http://localhost:5174,http://127.0.0.1:5174")

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
