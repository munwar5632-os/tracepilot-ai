from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.mcp.schemas import McpToolExecutionSummary

CitationType = Literal[
    "SERVICE", "HEALTH", "LOG", "METRIC", "INCIDENT", "INVESTIGATION", "KNOWLEDGE"
]
AssistantIntent = Literal[
    "FOLLOW_UP",
    "SERVICE_HEALTH",
    "LOGS",
    "METRICS",
    "INCIDENT",
    "KNOWLEDGE",
    "COMPARISON",
    "INVESTIGATION",
    "GENERAL",
]


class ChatHistoryItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["USER", "ASSISTANT"]
    content: str = Field(min_length=1, max_length=2000)


class AssistantChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    conversationId: str = Field(min_length=1, max_length=64)
    question: str = Field(min_length=1, max_length=2000)
    history: list[ChatHistoryItem] = Field(default_factory=list, max_length=12)
    incidentId: str | None = Field(default=None, max_length=64)
    incidentTitle: str | None = Field(default=None, max_length=180)


class AssistantCitation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=16)
    type: CitationType
    label: str = Field(min_length=1, max_length=180)
    refId: str | None = Field(default=None, max_length=128)


class AssistantModelOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answer: str = Field(min_length=1, max_length=6000)
    citation_ids: list[str] = Field(default_factory=list, max_length=16)
    insufficient_evidence: bool = False
    follow_up_suggestions: list[str] = Field(default_factory=list, max_length=4)


class AssistantMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid")

    requestId: str
    provider: str
    model: str
    workflowVersion: str
    durationMs: int
    promptTokens: int | None = None
    outputTokens: int | None = None
    retries: int = 0


class AssistantChatResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    success: Literal[True] = True
    answer: str
    intent: AssistantIntent
    insufficientEvidence: bool = False
    citations: list[AssistantCitation] = Field(default_factory=list, max_length=20)
    toolSummaries: list[McpToolExecutionSummary] = Field(default_factory=list, max_length=10)
    followUpSuggestions: list[str] = Field(default_factory=list, max_length=4)
    metadata: AssistantMetadata
