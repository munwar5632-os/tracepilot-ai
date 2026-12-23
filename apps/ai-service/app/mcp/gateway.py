from __future__ import annotations

import asyncio
from typing import Any, Protocol

import httpx

from app.mcp.schemas import McpScope
from app.providers.ollama import is_loopback_url
from app.services.sanitizer import redact_sensitive_text


class McpGatewayError(RuntimeError):
    """Sanitized error raised when an internal read-only MCP tool call fails."""

    def __init__(self, code: str, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class McpGateway(Protocol):
    async def call_tool(
        self,
        scope: McpScope,
        tool_name: str,
        arguments: dict[str, Any],
        timeout_seconds: float,
    ) -> dict[str, Any]: ...


def sanitize_mcp_payload(value: Any, *, max_string_len: int = 600) -> Any:
    """Recursively redact sensitive strings inside MCP tool payloads (defense in depth)."""
    if isinstance(value, str):
        cleaned = redact_sensitive_text(value)
        if len(cleaned) > max_string_len:
            return cleaned[:max_string_len] + "...[truncated]"
        return cleaned
    if isinstance(value, list):
        return [sanitize_mcp_payload(item, max_string_len=max_string_len) for item in value]
    if isinstance(value, dict):
        return {
            str(k): sanitize_mcp_payload(v, max_string_len=max_string_len) for k, v in value.items()
        }
    return value


class InternalMcpGateway:
    """HTTP gateway calling Express /api/v1/internal/mcp/tools/* with trusted scope headers."""

    def __init__(
        self,
        *,
        api_base_url: str,
        internal_api_key: str,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._api_base_url = api_base_url.rstrip("/")
        self._internal_api_key = internal_api_key.strip()
        self._client = client

    async def call_tool(
        self,
        scope: McpScope,
        tool_name: str,
        arguments: dict[str, Any],
        timeout_seconds: float,
    ) -> dict[str, Any]:
        if not self._internal_api_key:
            raise McpGatewayError(
                "MCP_AUTH_NOT_CONFIGURED",
                "Internal service token is not configured for MCP gateway.",
                status_code=503,
            )

        url = f"{self._api_base_url}/api/v1/internal/mcp/tools/{tool_name}"
        headers = {
            "Content-Type": "application/json",
            "X-Internal-Service-Token": self._internal_api_key,
            "X-Workspace-Id": scope.workspace_id,
            "X-Project-Id": scope.project_id,
            "X-Environment-Id": scope.environment_id,
            "X-Request-Id": scope.request_id,
        }

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(
            timeout=timeout_seconds,
            trust_env=not is_loopback_url(self._api_base_url),
        )
        try:
            response = await asyncio.wait_for(
                client.post(url, headers=headers, json=arguments),
                timeout=timeout_seconds,
            )
        except TimeoutError as exc:
            raise McpGatewayError(
                "MCP_TOOL_TIMEOUT",
                f"MCP tool '{tool_name}' timed out.",
                status_code=504,
            ) from exc
        except httpx.HTTPError as exc:
            raise McpGatewayError(
                "MCP_GATEWAY_UNAVAILABLE",
                f"MCP gateway unreachable for tool '{tool_name}'.",
                status_code=503,
            ) from exc
        finally:
            if owns_client:
                await client.aclose()

        try:
            payload = response.json()
        except ValueError as exc:
            raise McpGatewayError(
                "MCP_INVALID_RESPONSE",
                f"MCP gateway returned non-JSON response for '{tool_name}'.",
                status_code=502,
            ) from exc

        if response.status_code >= 400:
            err_obj = payload.get("error") if isinstance(payload, dict) else None
            code = err_obj.get("code") if isinstance(err_obj, dict) else None
            if response.status_code == 404:
                raise McpGatewayError(
                    str(code or "MCP_ACCESS_DENIED"),
                    f"Resource or authorized scope not found for '{tool_name}'.",
                    status_code=404,
                )
            if response.status_code in (401, 403):
                raise McpGatewayError(
                    str(code or "MCP_ACCESS_DENIED"),
                    f"Unauthorized access for MCP tool '{tool_name}'.",
                    status_code=response.status_code,
                )
            raise McpGatewayError(
                str(code or "MCP_TOOL_ERROR"),
                f"MCP tool '{tool_name}' failed with HTTP {response.status_code}.",
                status_code=response.status_code,
            )

        data = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(data, dict):
            raise McpGatewayError(
                "MCP_INVALID_RESPONSE",
                f"MCP gateway response missing data object for '{tool_name}'.",
                status_code=502,
            )
        sanitized = sanitize_mcp_payload(data)
        return sanitized if isinstance(sanitized, dict) else {}
