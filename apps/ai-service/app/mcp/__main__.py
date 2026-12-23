from __future__ import annotations

import os
import sys

from app.core.config import get_settings
from app.mcp.gateway import InternalMcpGateway
from app.mcp.schemas import McpScope
from app.mcp.server import create_readonly_mcp_server


def main() -> None:
    """Run the read-only TracePilot MCP server over stdio for local MCP clients."""
    settings = get_settings()
    workspace_id = os.environ.get("MCP_WORKSPACE_ID", "").strip()
    project_id = os.environ.get("MCP_PROJECT_ID", "").strip()
    environment_id = os.environ.get("MCP_ENVIRONMENT_ID", "").strip()
    if not (workspace_id and project_id and environment_id):
        sys.stderr.write(
            "Missing required scope env vars: "
            "MCP_WORKSPACE_ID, MCP_PROJECT_ID, MCP_ENVIRONMENT_ID\n"
        )
        raise SystemExit(1)

    scope = McpScope(
        workspace_id=workspace_id,
        project_id=project_id,
        environment_id=environment_id,
        request_id="stdio-mcp-session",
    )
    gateway = InternalMcpGateway(
        api_base_url=settings.api_base_url,
        internal_api_key=settings.ai_internal_api_key,
    )
    server = create_readonly_mcp_server(
        scope=scope,
        gateway=gateway,
        tool_timeout_seconds=settings.ai_mcp_tool_timeout_seconds,
    )
    server.run(transport="stdio")


if __name__ == "__main__":
    main()
