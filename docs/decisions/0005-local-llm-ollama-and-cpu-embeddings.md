# ADR-0005: Local Ollama (`qwen3:4b`) with CPU-Offloaded Embeddings

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
Target hardware is **Windows 11, 16 GB RAM, NVIDIA RTX 2050 (4 GB VRAM)** with zero mandatory paid APIs. Loading both an LLM and an embedding model onto 4 GB VRAM risks out-of-memory failures, GPU thrashing, and severe latency spikes.

## Decision
1. Run **Ollama** natively on Windows 11 with **`qwen3:4b`** (Q4 quantized fits within ~2.6–3.2 GB VRAM with `OLLAMA_NUM_CTX=4096`).
2. Run **`sentence-transformers/all-MiniLM-L6-v2`** (384 dims, ~90 MB) on **CPU** (`EMBEDDING_DEVICE=cpu`).
3. Keep `OLLAMA_KEEP_ALIVE=5m` so VRAM is released when idle.
4. Keep prompts compact (4096-token budget) and enforce deterministic post-validation of citations and JSON structure.

## Alternatives Considered
- **Paid cloud LLM APIs (OpenAI / Anthropic / Gemini):** Rejected as mandatory dependency; violates local-first zero-cost requirement (may be considered as an optional user-configured adapter in the far future, never required).
- **Larger local models (`8B`/`14B`):** Rejected. Exceeds 4 GB VRAM and degrades heavily to CPU RAM offloading.
- **GPU-accelerated embeddings:** Rejected. Competes directly with Ollama for the 4 GB VRAM pool while MiniLM CPU inference is already fast enough for small/medium runbook collections.

## Consequences / Trade-offs
- **Pros:** 100% free local inference, predictable VRAM usage, complete data privacy for incident logs.
- **Cons:** A 4B model has weaker multi-hop reasoning than frontier models. Mitigation: concise structured prompts, pre-aggregated metrics, explicit evidence validation, and mandatory uncertainty reporting.
