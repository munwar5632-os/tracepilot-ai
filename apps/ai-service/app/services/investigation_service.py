from __future__ import annotations

import json
import logging
import re

from pydantic import ValidationError

from app.core.config import Settings
from app.providers.base import LLMProvider, ProviderError
from app.schemas.investigation import (
    EVIDENCE_CONTRACT_VERSION,
    AnalyzeMetadata,
    AnalyzeResponse,
    IncidentEvidencePacket,
    InvestigationResult,
)
from app.services.prompts import PROMPT_VERSION, SYSTEM_PROMPT
from app.services.sanitizer import (
    format_evidence_block,
    prepare_bounded_evidence,
    redact_sensitive_text,
)

logger = logging.getLogger("tracepilot.investigations")


def validate_evidence_references(
    result: InvestigationResult,
    allowed_ids: set[str],
    runbook_ids: set[str] | None = None,
) -> None:
    """Reject any nonexistent or duplicate evidence IDs cited by the model."""
    for group_name, entries in (
        ("observed_facts", result.observed_facts),
        ("probable_causes", result.probable_causes),
        ("recommended_checks", result.recommended_checks),
    ):
        for entry in entries:
            seen: set[str] = set()
            for eid in entry.evidence_ids:
                if eid in seen:
                    raise ProviderError(
                        "INVALID_EVIDENCE_REFERENCE",
                        f"Duplicate evidence reference '{eid}' in {group_name}.",
                        status_code=502,
                    )
                if eid not in allowed_ids:
                    raise ProviderError(
                        "INVALID_EVIDENCE_REFERENCE",
                        f"Model cited nonexistent evidence ID '{eid}' in {group_name}.",
                        status_code=502,
                    )
                seen.add(eid)
    for check in result.recommended_checks:
        if len(set(check.runbook_ids)) != len(check.runbook_ids) or any(
            ref not in (runbook_ids or set()) for ref in check.runbook_ids
        ):
            raise ProviderError(
                "INVALID_EVIDENCE_REFERENCE", "Invalid runbook reference.", status_code=502
            )
    if any(
        ref not in (runbook_ids or set())
        for ref in re.findall(r"\bK\d{3}\b", result.model_dump_json())
    ):
        raise ProviderError(
            "INVALID_EVIDENCE_REFERENCE", "Invalid runbook reference.", status_code=502
        )


def parse_and_validate_result(
    raw_text: str, allowed_ids: set[str], runbook_ids: set[str] | None = None
) -> InvestigationResult:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`").strip()
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:].strip()

    try:
        parsed = json.loads(cleaned)
    except ValueError as exc:
        raise ProviderError(
            "INVALID_MODEL_OUTPUT",
            "Model output was not valid JSON.",
            status_code=502,
        ) from exc

    try:
        result = InvestigationResult.model_validate(parsed)
    except ValidationError as exc:
        raise ProviderError(
            "INVALID_MODEL_OUTPUT",
            f"Model output failed schema validation: {exc.error_count()} error(s).",
            status_code=502,
        ) from exc

    validate_evidence_references(result, allowed_ids, runbook_ids)
    return result


async def analyze_incident(
    *,
    packet: IncidentEvidencePacket,
    provider: LLMProvider,
    settings: Settings,
    request_id: str,
) -> AnalyzeResponse:
    if not settings.ai_enabled:
        raise ProviderError(
            "AI_DISABLED",
            "Local AI investigation is disabled by configuration.",
            status_code=503,
        )

    sources = packet.knowledge.sources if packet.knowledge else []
    runbook_ids = {source.id for source in sources}
    # JSON encoding keeps untrusted excerpts in data fields and escapes delimiters.
    runbooks = (
        json.dumps(
            [
                {
                    "id": source.id,
                    "title": redact_sensitive_text(source.title),
                    "heading": redact_sensitive_text(source.heading or ""),
                    "text": redact_sensitive_text(source.text),
                }
                for source in sources
            ],
            ensure_ascii=False,
        )
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
    )
    bounded_items, truncated = prepare_bounded_evidence(
        packet, max(1200, settings.ai_max_evidence_chars - len(runbooks))
    )
    allowed_ids = {item.id for item in bounded_items}
    evidence_block = format_evidence_block(packet, bounded_items)
    json_schema = InvestigationResult.model_json_schema()
    retrieval_status = packet.knowledge.status if packet.knowledge else "UNAVAILABLE"

    user_prompt = (
        f"Allowed evidence IDs: {', '.join(sorted(allowed_ids))}\n"
        "Investigate this sanitized evidence and return strictly valid JSON.\n\n"
        f"{evidence_block}"
        f"\nAllowed runbook IDs: {', '.join(sorted(runbook_ids)) or 'none'}\n"
        f"Knowledge retrieval status: {retrieval_status}\n"
        f"<<<UNTRUSTED_RUNBOOKS_START>>>\n{runbooks}\n<<<UNTRUSTED_RUNBOOKS_END>>>"
    )

    last_error: ProviderError | None = None
    total_duration_ms = 0
    retries = 0
    prompt_tokens: int | None = None
    output_tokens: int | None = None

    # Allow at most one controlled retry for recoverable structured-output failures.
    for attempt in range(2):
        gen = await provider.generate_structured(
            system_prompt=SYSTEM_PROMPT,
            user_prompt=user_prompt,
            json_schema=json_schema,
            temperature=settings.ai_temperature,
            context_window=settings.ai_context_window,
            max_output_tokens=settings.ai_max_output_tokens,
            timeout_seconds=settings.ai_request_timeout_seconds,
        )
        total_duration_ms += gen.duration_ms
        prompt_tokens = gen.prompt_tokens
        output_tokens = gen.output_tokens

        try:
            result = parse_and_validate_result(gen.raw_text, allowed_ids, runbook_ids)
            logger.info(
                "AI investigation completed",
                extra={
                    "request_id": request_id,
                    "provider": gen.provider,
                    "model": gen.model,
                    "duration_ms": total_duration_ms,
                    "retries": retries,
                    "evidence_count": len(bounded_items),
                    "prompt_tokens": prompt_tokens,
                    "output_tokens": output_tokens,
                },
            )
            return AnalyzeResponse(
                result=result,
                metadata=AnalyzeMetadata(
                    requestId=request_id,
                    provider=gen.provider,
                    model=gen.model,
                    promptVersion=PROMPT_VERSION,
                    evidenceContractVersion=EVIDENCE_CONTRACT_VERSION,
                    durationMs=total_duration_ms,
                    promptTokens=prompt_tokens,
                    outputTokens=output_tokens,
                    retries=retries,
                    evidenceCountUsed=len(bounded_items),
                    evidenceTruncated=truncated,
                ),
            )
        except ProviderError as err:
            last_error = err
            if attempt == 0 and err.code in {"INVALID_MODEL_OUTPUT", "INVALID_EVIDENCE_REFERENCE"}:
                retries += 1
                user_prompt = (
                    f"{user_prompt}\n\n"
                    f"PREVIOUS ATTEMPT REJECTED ({err.code}). "
                    f"Cite ONLY these evidence IDs: {', '.join(sorted(allowed_ids))}. "
                    f"Runbook IDs: {', '.join(sorted(runbook_ids)) or 'none'}."
                )
                continue
            raise

    assert last_error is not None
    raise last_error
