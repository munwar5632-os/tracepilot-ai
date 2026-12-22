# Phase 9A - Local RAG backend

Retrieval-Augmented Generation starts with retrieval. A document supplies troubleshooting evidence and an embedding represents its meaning as numbers. The selected MiniLM model uses a 384-wide hidden representation, pooled into one 384-dimensional sentence/paragraph vector. Each vector is normalized to unit length. Similar directions indicate similar text.

## Flow

Markdown/text or pasted text enters the authenticated Express API. It checks type, size and scope, normalizes Unicode/line endings and redacts sensitive information before PostgreSQL stores the sanitized version. A durable PENDING version supplies a BullMQ job containing only its UUID. The dedicated indexing consumer calls the internal authenticated FastAPI endpoint. Python parses Markdown heading hierarchy and code fences, chunks with the real tokenizer, and embeds the chunks on CPU in bounded batches. The API validates every vector and commits all chunks and the active version pointer in one transaction.

Chunking keeps each model input under MiniLM's 256-token maximum, including special tokens and heading context. Approximately 200 tokens per chunk and 35 shared tokens at the boundary retain continuity. The algorithm preserves source text by tokenizer character offsets and prefers paragraph/sentence boundaries. Heading hierarchy is retained and included in embeddings. Explicit limits prevent silent truncation.

PostgreSQL stores `vector(384)` and a generated `tsvector` with GIN. Semantic retrieval uses exact cosine distance, so a normalized vector with a high cosine similarity is semantically close. Keyword retrieval uses PostgreSQL's simple dictionary to retain technical identifiers, and independently ranks normalized AND/OR terms. Full-text GIN handles lexical matching. No extra database is needed.

Hybrid search uses Reciprocal Rank Fusion (RRF). Each candidate gets 1/(60 + rank) from each list where it appears; the scores are summed, duplicates merge by chunk ID, and UUID breaks ties. For example, rank 1 in semantic and rank 3 in keyword has 1/61 + 1/63 = 0.03227. Raw keyword and cosine scores remain separate because their scales differ. Semantic candidates below the configured similarity threshold are excluded; lexical results report matching rank and score. Retrieval results are candidate references requiring evidence validation in Phase 9B.

Tenant scope is applied inside the SQL query before ranking. Workspace-wide documents and applicable project/service documents may contribute. Parent FKs enforce workspace/project/service consistency. Older READY versions retain their chunks while a replacement indexes. Publication is atomic; a failed new version leaves the old version active. Archived documents are excluded from new retrieval, while known authorized historical chunk references remain available.

Exact vector scans fit the current demonstration corpus. Consider HNSW only after measuring materially increased latency and recall on a larger corpus (e.g. several thousand to tens of thousands of chunks). Compare exact top-K recall and filtered-query latency before adopting it.

## Orders API example

Phase 8B's automatically detected error-log burst includes preserved PostgreSQL pool timeout and HTTP 503 observations. The deterministic query builder reads the scoped completed investigation snapshot, prioritizes distinct sanitized errors, removes correlation identifiers and falls back to current incident evidence when no saved snapshot exists. The resulting query feeds semantic, keyword or hybrid retrieval. Runbook references include document/version/chunk IDs so a later investigation can cite a fixed historical version.

Phase 9A performs retrieval only. Phase 9B will decide how to include authorized, relevant chunks in the bounded LLM evidence context and validate citations/uncertainty. Core observability and the existing Phase 8A/8B investigation pipeline remain independent of this knowledge base.

Model details: [official MiniLM model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2).

## Phase 9B - From retrieval to read-only investigation

The workspace Knowledge Base page uses the Phase 9A REST endpoints and the existing role permissions. The investigation worker retrieves knowledge after its atomic job claim, independently of the user's HTTP request. It reuses scoped incident-aware hybrid search, keeps at most three semantically relevant excerpts, sanitizes them, and writes a knowledge snapshot alongside the original evidence before model inference. A retrieval timeout or empty result still permits incident-only analysis. Both queues remain independent.

The model sees an incident evidence block with E references and a separate untrusted documentation block with K references. Only recommended diagnostic checks may cite K references. FastAPI and Express validate citations against their supplied snapshot, and the UI labels documentation-informed checks. The version and chunk UUIDs remain stored even after later updates or archive. No generated content executes or mutates anything; engineers assess suggested checks themselves.
