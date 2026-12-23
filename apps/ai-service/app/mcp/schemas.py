from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

LogLevel = Literal["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL"]
ServiceStatus = Literal["UNKNOWN", "HEALTHY", "DEGRADED", "DOWN", "PAUSED"]
CheckOutcome = Literal["SUCCESS", "FAILURE"]
SearchMode = Literal["hybrid", "semantic", "keyword"]

UUID_PATTERN = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"


@dataclass(frozen=True)
class McpScope:
    """Trusted server-side tenant scope bound to the MCP session, never supplied by the model."""

    workspace_id: str
    project_id: str
    environment_id: str
    request_id: str


class ListServicesArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    limit: int = Field(default=25, ge=1, le=50)
    status: ServiceStatus | None = None
    search: str | None = Field(default=None, min_length=1, max_length=120)


class GetServiceHealthHistoryArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    serviceId: str = Field(pattern=UUID_PATTERN)
    from_ts: str | None = Field(default=None, alias="from", max_length=64)
    to_ts: str | None = Field(default=None, alias="to", max_length=64)
    outcome: CheckOutcome | None = None
    limit: int = Field(default=15, ge=1, le=30)


class SearchLogsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    serviceId: str | None = Field(default=None, pattern=UUID_PATTERN)
    levels: list[LogLevel] | None = Field(default=None, max_length=6)
    search: str | None = Field(default=None, min_length=1, max_length=160)
    requestId: str | None = Field(default=None, min_length=1, max_length=128)
    from_ts: str | None = Field(default=None, alias="from", max_length=64)
    to_ts: str | None = Field(default=None, alias="to", max_length=64)
    limit: int = Field(default=15, ge=1, le=30)


class GetMetricsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    serviceId: str | None = Field(default=None, pattern=UUID_PATTERN)
    instanceId: str | None = Field(default=None, min_length=1, max_length=128)
    from_ts: str | None = Field(default=None, alias="from", max_length=64)
    to_ts: str | None = Field(default=None, alias="to", max_length=64)
    limit: int = Field(default=15, ge=1, le=30)


class GetIncidentDetailsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    incidentId: str = Field(pattern=UUID_PATTERN)


class ListPreviousInvestigationsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    incidentId: str = Field(pattern=UUID_PATTERN)
    limit: int = Field(default=5, ge=1, le=10)


class SearchKnowledgeBaseArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=2, max_length=240)
    serviceId: str | None = Field(default=None, pattern=UUID_PATTERN)
    mode: SearchMode = "hybrid"
    limit: int = Field(default=3, ge=1, le=5)


class McpToolExecutionSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tool: str
    status: Literal["OK", "ERROR", "TIMEOUT"]
    durationMs: int = Field(ge=0)
    resultChars: int = Field(default=0, ge=0)
    errorCode: str | None = None
