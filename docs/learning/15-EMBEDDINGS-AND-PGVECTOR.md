# 15 — Embeddings & `pgvector`

## What It Is

An **embedding** maps text into a fixed-length vector of numbers (here, **384 floating-point dimensions**) such that semantically similar passages sit close together in vector space. TracePilot AI generates embeddings locally on **CPU** using `sentence-transformers/all-MiniLM-L6-v2` and stores them in PostgreSQL using **`pgvector`**.

---

## Why CPU Embeddings on a 4 GB VRAM Laptop?

*(Documented in `AGENTS.md` and ADR-0005.)* Keeping MiniLM on **CPU** (`device="cpu"`, `torch.set_num_threads(2)`, `HF_HUB_OFFLINE=1`, `local_files_only=True`) avoids evicting `qwen3:4b` from the RTX 2050's 4 GB VRAM budget.

---

## Lifecycle #6 — Indexing a Knowledge Document

```mermaid
sequenceDiagram
  participant U as Engineer (Browser)
  participant API as Express KnowledgeService
  participant AI as FastAPI /api/v1/knowledge/index
  participant ST as MiniLM (CPU, 2 threads)
  participant DB as PostgreSQL (pgvector)

  U->>API: POST /api/v1/workspaces/:ws/knowledge/documents
  API->>DB: Save document + version (PENDING)
  API->>AI: POST /index { text } + X-Internal-Service-Token
  AI->>ST: Section-aware Markdown chunking (target=200, overlap=35, max=256 tokens)
  ST-->>AI: Normalized 384-dim vectors + SHA-256 checksums
  AI-->>API: Validated chunks[]
  API->>DB: Transaction: insert knowledge_chunks + flip activeVersionId (atomic swap!)
```

---

## Actual Code Excerpt: Section-Aware Chunking & Unit Normalization

From [apps/ai-service/app/knowledge/embedding.py](file:///D:/TracePilot%20AI/apps/ai-service/app/knowledge/embedding.py#L18-L25) and [lines 114–129](file:///D:/TracePilot%20AI/apps/ai-service/app/knowledge/embedding.py#L114-L129):

```python
def validate_vector(vector: list[float]) -> list[float]:
    if len(vector) != DIMENSIONS or not all(math.isfinite(v) for v in vector):
        raise ValueError("Invalid embedding dimensions or values")
    if not math.isclose(math.sqrt(sum(v * v for v in vector)), 1, abs_tol=0.01):
        raise ValueError("Embedding is not normalized")
    return vector
```

```python
    def model(self):
        with self._lock:
            if self._model is None:
                os.environ.setdefault("HF_HUB_OFFLINE", "1")
                os.environ.setdefault("OMP_NUM_THREADS", "2")
                import torch
                from sentence_transformers import SentenceTransformer

                torch.set_num_threads(2)

                self._model = SentenceTransformer(MODEL, device="cpu", local_files_only=True)
                if self._model.get_embedding_dimension() != DIMENSIONS:
                    self._model = None
                    raise ValueError("Unexpected model dimension")
            return self._model
```

**Explanation:**
1. **Why Markdown fence awareness?** `sections()` tracks ```` ``` ```` / `~~~` fences so `# comments` inside code blocks are never misread as Markdown headings!
2. **Why prepend the heading hierarchy (`prefix = " > ".join(headings)`)?** So a chunk reading *"Run `npm run demo:healthy`"* carries its parent context (*"Orders API Runbook > Recovery Procedure"*) directly inside its vector representation!
3. **Why normalize vectors to length `1.0`?** Because cosine similarity between unit vectors equals their fast dot product.
4. **Why atomic version swap?** If re-indexing a runbook fails halfway, the **previous indexed version remains active** instead of leaving users with broken search.

---

## Cold-Start Behavior (Real Measurement)

- First CPU load of PyTorch + `all-MiniLM-L6-v2` takes **~18.7 seconds** (observed live in Phase 14: `search_knowledge_base:OK(18663ms)`).
- Subsequent warm queries complete in milliseconds.
- TracePilot handles cold start with raised MCP/RAG timeouts (`45s`/`50s`) plus an optional `EMBEDDING_WARMUP_ON_STARTUP` flag (defaults to `false` to keep idle startup RAM light).

---

## Common Mistakes

1. **Chunking purely by character count (`text[0:500]`):** Cuts mid-word, splits headings from commands, and destroys code blocks.
2. **Rebuilding a document by deleting old chunks before embedding new ones succeeds:** Loses searchable docs if the AI service is offline.
3. **Letting PyTorch spawn 12+ OpenMP threads on a laptop:** Causes heavy context-switching stalls alongside Node.js and Docker; pinning `torch.set_num_threads(2)` keeps the machine responsive.

---

## Practical Exercises

1. Run `npm run test:knowledge` and inspect how atomic version replacement preserves the previous version on failure.
2. Open `apps/ai-service/tests/test_knowledge.py` and trace how `chunk_document` keeps code fences intact.
3. Check the `knowledge_chunks` validation schema in `apps/api/src/modules/knowledge/knowledge.validation.ts`.

---

## Interview Questions & Answers

- **Beginner:** *Why add chunk overlap (`overlap=35` tokens)?*  
  **Answer:** So sentences or procedures that straddle a chunk boundary appear complete in at least one chunk instead of losing context.
- **Intermediate:** *Why store a SHA-256 checksum for every chunk?*  
  **Answer:** To deduplicate identical content, detect drift across re-indexing, and verify data integrity.
- **Advanced:** *How does `local_files_only=True` and `HF_HUB_OFFLINE=1` improve reliability and privacy?*  
  **Answer:** It guarantees embeddings work completely offline with zero accidental outbound Hugging Face telemetry or runtime hangs when DNS/internet is unavailable.
