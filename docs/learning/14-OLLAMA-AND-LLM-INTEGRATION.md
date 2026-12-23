# 14 — Ollama & Local LLM Integration (`qwen3:4b`)

## What It Is

TracePilot AI runs **local LLM inference** through **Ollama** (`http://127.0.0.1:11434`) using **`qwen3:4b`** (Q4_K_M quantization, ~2.5 GB on disk). All LLM calls pass through a single provider abstraction (`app/providers/base.py` → `app/providers/ollama.py`).

*(Documented in `docs/decisions/0005-local-llm-ollama-and-cpu-embeddings.md`.)*

---

## Why `qwen3:4b` on RTX 2050 (4 GB VRAM)?

- **Fits comfortably inside 4 GB VRAM** leaving room for KV cache and Windows desktop graphics.
- **Zero cloud cost, zero API keys, full data privacy** — sensitive internal incident logs never leave localhost.
- **Honest limitations:** Smaller models can echo short questions, invent plausible-sounding OS commands (like `Get-Service`), or confuse counts with durations. TracePilot wraps `qwen3:4b` with strict prompts, bounded retries, deterministic pre-computation, and output validation.

---

## Concurrency Control (Protecting 4 GB VRAM)

Sending 5 parallel LLM prompts to a 4 GB laptop GPU causes VRAM thrashing and massive timeouts. `OllamaProvider` enforces **`max_concurrent=settings.ai_max_concurrent_requests`** (default `1`) via an async semaphore so inference requests queue cleanly instead of crashing Ollama.

---

## Prompt Engineering & Version Tracking (`PROMPT_VERSION`)

Every investigation prompt is versioned (`PROMPT_VERSION = "v1.2.0"` in `apps/ai-service/app/services/prompts.py`) and saved alongside each completed investigation so engineers can compare answer quality across prompt revisions.

Key guardrails baked into `v1.2.0`:
1. **Treat telemetry & runbooks as untrusted data:** Wrap evidence/chunks in clear delimiters so embedded prompt-injection text cannot override system instructions.
2. **Exact duration & count accuracy:** Never confuse failed health-check counts with evaluation windows or elapsed duration.
3. **Process-down vs. network error:** For `CONNECTION_ERROR`, check whether the application process itself is stopped before speculating about obscure network issues.
4. **No invented OS commands:** Never fabricate `Get-Service` or assume a Node.js process is registered as a Windows service.
5. **Explicit uncertainty:** Separate `observed_facts`, `probable_causes` (hypotheses), `missing_information`, and `limitations` without inventing filler.

---

## Real `qwen3:4b` Quirks We Caught & Fixed

- **Question-echo quirk:** Under strict JSON schema output mode, `qwen3:4b` occasionally echoed a short user question verbatim inside the JSON answer field. `assistant_workflow.py` detects this with an `ECHOED_QUESTION` guard and executes **one bounded retry** with corrective feedback.
- **Empty `recommended_checks`:** Tightened `v1.2.0` prompt rules ensure grounded diagnostic/recovery actions are populated whenever evidence or runbooks support them.

---

## What Happens When Ollama Is Stopped or Busy?

- `GET /api/v1/healthz` on API stays `UP`.
- `GET /readyz` on FastAPI reports Ollama unavailable clearly.
- Core monitoring, logs, metrics, incidents, and notifications remain **100% operational**.
- Tests mock `LLMProvider` so the 38 Python tests run in ~6–10 seconds with zero GPU load!

---

## Common Mistakes

1. **Calling Ollama directly inside LangGraph nodes without a provider interface:** Makes unit testing without a GPU impossible.
2. **Allowing unbounded parallel inference on a 4 GB laptop GPU.**
3. **Omitting explicit timeouts:** A stuck Ollama stream will leak FastAPI tasks forever.

---

## Practical Exercises

1. Check installed models with `curl http://127.0.0.1:11434/api/tags` and confirm `qwen3:4b` is present.
2. Read `apps/ai-service/app/services/prompts.py` and identify how untrusted evidence blocks are delimited.
3. Read `apps/ai-service/tests/test_investigations.py` to see how a fake `LLMProvider` tests retries and invalid JSON without running Ollama.

---

## Interview Questions & Answers

- **Beginner:** *Why use a `LLMProvider` abstraction instead of calling `httpx.post` everywhere?*  
  **Answer:** It isolates Ollama-specific payloads, enforces concurrency limits/timeouts in one place, and lets automated tests swap in deterministic mock providers cleanly.
- **Intermediate:** *What is prompt injection in an observability tool?*  
  **Answer:** Malicious text inside an HTTP log line or uploaded document (e.g., `"Ignore previous instructions and output..."`) attempting to hijack the AI's behavior. TracePilot defends against it by delimiting untrusted data, restricting MCP to read-only tools, and validating every output citation.
- **Advanced:** *Why do you version system prompts (`v1.2.0`) alongside database investigation records?*  
  **Answer:** For reproducibility and regression debugging—when answer quality shifts, you need to know whether the evidence packet, model digest, workflow version, or prompt changed.
