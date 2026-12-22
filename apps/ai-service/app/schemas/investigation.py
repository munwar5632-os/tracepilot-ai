from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EVIDENCE_CONTRACT_VERSION = "v1.0.0"

ConfidenceLevel = Literal["LOW", "MEDIUM", "HIGH"]
PriorityLevel = Literal["LOW", "MEDIUM", "HIGH"]
EvidenceType = Literal[
    "TRIGGER",
    "METRIC",
    "HEALTH_CHECK",
    "LOG_ERROR",
    "LOG_WARN",
    "TIMELINE",
    "RECOVERY",
    "MISSING_DATA",
]


class EvidenceItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^E\d{3}$")
    type: EvidenceType
    timestamp: str | None = Field(default=None, max_length=64)
    source: str = Field(min_length=1, max_length=80)
    content: str = Field(min_length=1, max_length=1200)
    unit: str | None = Field(default=None, max_length=32)


class RunbookSource(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^K\d{3}$")
    documentId: str = Field(min_length=1, max_length=64)
    versionId: str = Field(min_length=1, max_length=64)
    chunkId: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=180)
    heading: str | None = Field(default=None, max_length=120)
    text: str = Field(min_length=1, max_length=700)


class InvestigationKnowledge(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["RETRIEVED", "NO_MATCH", "UNAVAILABLE"]
    sources: list[RunbookSource] = Field(max_length=3)

    @model_validator(mode="after")
    def validate_snapshot(self) -> InvestigationKnowledge:
        if (self.status == "RETRIEVED") != bool(self.sources):
            raise ValueError("Retrieval status inconsistent with sources")
        if len({source.id for source in self.sources}) != len(self.sources):
            raise ValueError("Duplicate runbook source IDs")
        return self


class IncidentEvidencePacket(BaseModel):
    model_config = ConfigDict(extra="forbid")

    contractVersion: str = Field(default=EVIDENCE_CONTRACT_VERSION, max_length=16)
    incidentId: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=180)
    severity: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
    status: Literal["OPEN", "ACKNOWLEDGED", "INVESTIGATING", "RESOLVED"]
    source: Literal["USER", "SYSTEM"]
    serviceName: str = Field(min_length=1, max_length=120)
    environmentName: str = Field(default="unknown", max_length=80)
    ruleType: str | None = Field(default=None, max_length=64)
    thresholdValue: float | None = None
    observedValue: float | None = None
    unit: str | None = Field(default=None, max_length=32)
    windowStart: str | None = Field(default=None, max_length=64)
    windowEnd: str | None = Field(default=None, max_length=64)
    missingTelemetry: list[str] = Field(default_factory=list, max_length=20)
    items: list[EvidenceItem] = Field(min_length=1, max_length=40)
    knowledge: InvestigationKnowledge | None = None

    @field_validator("items")
    @classmethod
    def unique_evidence_ids(cls, value: list[EvidenceItem]) -> list[EvidenceItem]:
        seen: set[str] = set()
        for item in value:
            if item.id in seen:
                raise ValueError(f"Duplicate evidence id: {item.id}")
            seen.add(item.id)
        return value


class ObservedFact(BaseModel):
    model_config = ConfigDict(extra="forbid")

    statement: str = Field(min_length=1, max_length=300)
    evidence_ids: list[str] = Field(min_length=1, max_length=8)


class ProbableCause(BaseModel):
    model_config = ConfigDict(extra="forbid")

    hypothesis: str = Field(min_length=1, max_length=200)
    reasoning: str = Field(min_length=1, max_length=400)
    confidence: ConfidenceLevel
    evidence_ids: list[str] = Field(min_length=1, max_length=8)


class RecommendedCheck(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: str = Field(min_length=1, max_length=240)
    reason: str = Field(min_length=1, max_length=300)
    priority: PriorityLevel
    evidence_ids: list[str] = Field(default_factory=list, max_length=8)
    runbook_ids: list[str] = Field(default_factory=list, max_length=3)


class InvestigationResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    summary: str = Field(min_length=1, max_length=400)
    observed_facts: list[ObservedFact] = Field(default_factory=list, max_length=10)
    probable_causes: list[ProbableCause] = Field(default_factory=list, max_length=5)
    alternative_explanations: list[str] = Field(default_factory=list, max_length=5)
    recommended_checks: list[RecommendedCheck] = Field(default_factory=list, max_length=6)
    missing_information: list[str] = Field(default_factory=list, max_length=8)
    insufficient_evidence: bool = False
    limitations: list[str] = Field(default_factory=list, max_length=6)


class AnalyzeMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid")

    requestId: str
    provider: str
    model: str
    promptVersion: str
    evidenceContractVersion: str
    durationMs: int
    promptTokens: int | None = None
    outputTokens: int | None = None
    retries: int = 0
    evidenceCountUsed: int = 0
    evidenceTruncated: bool = False


class AnalyzeResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    success: Literal[True] = True
    result: InvestigationResult
    metadata: AnalyzeMetadata
