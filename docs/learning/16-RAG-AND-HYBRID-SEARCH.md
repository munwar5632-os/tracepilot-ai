# 16 — RAG & Hybrid Search (RRF + Heading Diversity)

## What It Is

**RAG (Retrieval-Augmented Generation)** retrieves authorized, relevant snippets from a knowledge base and injects them into the LLM's prompt so answers are grounded in **your team's real runbooks** instead of guesswork.

TracePilot AI uses **Hybrid Search**: combining **semantic vector similarity (`pgvector`)** + **keyword full-text search (PostgreSQL)** via **Reciprocal Rank Fusion (RRF)**, followed by **heading-level diversity**.

---

## Why Hybrid Search Beats Vector-Only Search

- **Semantic search** excels at meaning (*"service won't connect"* matches *"connection refused"*).
- **Keyword search** excels at exact tokens (*"Orders API"*, *"4200"*, *"ECONNREFUSED"*, *"npm run demo:healthy"*), which dense vectors can blur.
- **RRF (`fuseRanks`)** combines both ranked lists cleanly using rank positions—no fragile score scaling needed (`1 / (k + rank)`).

---

## Actual Code Excerpt: Heading-Level Diversity

From [apps/api/src/modules/knowledge/knowledge.service.ts](file:///D:/TracePilot%20AI/apps/api/src/modules/knowledge/knowledge.service.ts#L445-L470):

```ts
      const rawRanked =
        input.mode === 'hybrid'
          ? fuseRanks(semantic, keyword, Math.max(input.limit * 2, input.limit), deps.rrfConstant)
          : (input.mode === 'semantic' ? semantic : keyword)
              .slice(0, Math.max(input.limit * 2, input.limit))
              .map((item, index) => ({
                ...item,
                rank: index + 1,
                semanticSimilarity: input.mode === 'semantic' ? item.score : null,
                keywordScore: input.mode === 'keyword' ? item.score : null,
              }));
      // Apply heading-level diversity so diagnostic and recovery sections aren't crowded out
      // by duplicate chunks from the same section heading.
      const seenHeadings = new Set<string>();
      const diverse: typeof rawRanked = [];
      const overflow: typeof rawRanked = [];
      for (const item of rawRanked) {
        const key = `${item.documentId}:${(item.heading ?? '').toLowerCase()}`;
        if (!seenHeadings.has(key) && diverse.length < input.limit) {
          seenHeadings.add(key);
          diverse.push(item);
        } else {
          overflow.push(item);
        }
      }
      const items = [...diverse, ...overflow].slice(0, input.limit);
```

**Explanation (Real Defect Fixed!):** Previously, a long `## Symptoms` section could occupy 3 of 4 returned chunks, crowding out `## Diagnostic Checks` and `## Recovery Procedure`. Oversampling `2x` candidates and picking one chunk per `(documentId, heading)` first guarantees balanced context before filling any remaining slots from `overflow`.

---

## Follow-Up Query Expansion for Pronouns

In `apps/ai-service/app/graph/assistant_workflow.py`, if a user asks *"How do I restart it?"*, vector search on `"it"` alone is terrible! TracePilot detects pronoun references (`it`, `that`, `this`, `them`, `issue`) and appends a snippet from the prior `USER` turn so RAG retrieves the right runbook.

---

## Citation Grounding (`K-*` & `E-*`)

Every retrieved chunk gets a stable short reference (`K-1`, `K-2`, ...). Before returning an answer to the user, TracePilot checks that cited `K-*` IDs actually exist in the retrieved snapshot—**hallucinated citations are rejected** (and retried once cleanly).

---

## Common Mistakes

1. **Retrieving across workspaces without filtering `workspace_id` first** (classic multi-tenant RAG data leak!).
2. **Dumping entire runbooks into a 4B model's context window** instead of top-K diverse chunks.
3. **Hardcoding service names or commands inside prompts** instead of letting retrieval surface exact commands from authorized documents.

---

## Practical Exercises

1. Compare `mode: 'semantic'`, `'keyword'`, and `'hybrid'` in the Knowledge Base UI on an exact command like `demo:healthy` vs. a conceptual phrase like `application unavailable`.
2. Inspect `incidentQuery()` in [apps/api/src/modules/knowledge/knowledge.service.ts](file:///D:/TracePilot%20AI/apps/api/src/modules/knowledge/knowledge.service.ts#L483-L530) to see how incidents build sanitized RAG search queries automatically.
3. Read `apps/api/tests/knowledge/knowledge.integration.test.ts` to verify tenant fencing on vector search.

---

## Interview Questions & Answers

- **Beginner:** *What is the difference between RAG and fine-tuning?*  
  **Answer:** Fine-tuning bakes knowledge into model weights (slow, expensive, hard to revoke/update). RAG fetches fresh, workspace-authorized documents at query time with citations and instant updates.
- **Intermediate:** *Why use Reciprocal Rank Fusion (RRF) instead of adding vector cosine similarity + BM25 scores?*  
  **Answer:** Cosine similarity (`0..1`) and full-text rank scores have incompatible scales and distributions. RRF combines **rank positions**, making it stable and tuning-light.
- **Advanced:** *How does heading-level diversity improve answer completeness without increasing token budget?*  
  **Answer:** Instead of spending all `limit` slots on redundant chunks from one section, it surfaces distinct sections (`Symptoms`, `Diagnostic Checks`, `Recovery Procedure`) inside the exact same prompt size.
