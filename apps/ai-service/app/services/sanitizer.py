from __future__ import annotations

import re

from app.schemas.investigation import EvidenceItem, IncidentEvidencePacket

# Defensive secret scrubbing at the FastAPI boundary (defense in depth after Express sanitization).
_SECRET_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----"),
        "[PRIVATE_KEY_REDACTED]",
    ),
    (re.compile(r"\bBearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE), "Bearer [REDACTED]"),
    (
        re.compile(
            r"(?i)\b(authorization|cookie|set-cookie|x-api-key|x-tracepilot-key|"
            r"api[_-]?key|password|passwd|secret|token|jwt)\b(\s*[:=]\s*)"
            r"(?:\"[^\"]*\"|'[^']*'|[^\s,;]+)"
        ),
        r"\1\2[REDACTED]",
    ),
    (
        re.compile(r"(?i)\b(postgres(?:ql)?|mysql|mongodb|redis)://[^\s\"']+"),
        r"\1://[REDACTED]",
    ),
]

_PRIORITY_ORDER: dict[str, int] = {
    "TRIGGER": 0,
    "HEALTH_CHECK": 1,
    "METRIC": 2,
    "LOG_ERROR": 3,
    "TIMELINE": 4,
    "RECOVERY": 5,
    "LOG_WARN": 6,
    "MISSING_DATA": 7,
}


def redact_sensitive_text(text: str) -> str:
    cleaned = text
    for pattern, replacement in _SECRET_PATTERNS:
        cleaned = pattern.sub(replacement, cleaned)
    return cleaned


def prepare_bounded_evidence(
    packet: IncidentEvidencePacket,
    max_chars: int,
) -> tuple[list[EvidenceItem], bool]:
    """
    Sanitizes all untrusted text fields and enforces a strict character budget.
    Always preserves the triggering observation (`TRIGGER` / `E001`) first.
    """
    sanitized_items = [
        item.model_copy(
            update={
                "source": redact_sensitive_text(item.source),
                "content": redact_sensitive_text(item.content),
            }
        )
        for item in packet.items
    ]

    ordered = sorted(sanitized_items, key=lambda it: (_PRIORITY_ORDER.get(it.type, 9), it.id))
    selected: list[EvidenceItem] = []
    used_chars = 0
    truncated = False

    for idx, item in enumerate(ordered):
        line_cost = len(item.content) + len(item.source) + 64
        if idx == 0:
            # Never silently discard the highest-priority / triggering observation.
            selected.append(item)
            used_chars += line_cost
            continue
        if used_chars + line_cost > max_chars:
            truncated = True
            continue
        selected.append(item)
        used_chars += line_cost

    # Re-sort by evidence ID for clean readability in prompts.
    selected.sort(key=lambda it: it.id)
    return selected, truncated


def format_evidence_block(packet: IncidentEvidencePacket, items: list[EvidenceItem]) -> str:
    lines: list[str] = [
        "<<<UNTRUSTED_INCIDENT_EVIDENCE_START>>>",
        f"Incident ID: {packet.incidentId}",
        f"Title: {redact_sensitive_text(packet.title)}",
        f"Service: {redact_sensitive_text(packet.serviceName)}",
        f"Environment: {redact_sensitive_text(packet.environmentName)}",
        f"Severity: {packet.severity} | Status: {packet.status} | Source: {packet.source}",
    ]
    if packet.ruleType:
        lines.append(
            f"Rule: {packet.ruleType} | Observed: {packet.observedValue} {packet.unit or ''} "
            f"| Threshold: {packet.thresholdValue} {packet.unit or ''}".strip()
        )
    if packet.windowStart or packet.windowEnd:
        lines.append(f"Window: {packet.windowStart or 'n/a'} to {packet.windowEnd or 'n/a'}")
    if packet.missingTelemetry:
        joined = ", ".join(redact_sensitive_text(m) for m in packet.missingTelemetry)
        lines.append(f"Missing telemetry: {joined}")
    lines.append("Evidence Items:")
    for item in items:
        ts = item.timestamp or "n/a"
        unit = f" {item.unit}" if item.unit else ""
        lines.append(f"- [{item.id}] ({item.type}, {ts}, {item.source}): {item.content}{unit}")
    lines.append("<<<UNTRUSTED_INCIDENT_EVIDENCE_END>>>")
    return "\n".join(lines)
