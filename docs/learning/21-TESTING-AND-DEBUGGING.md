# 21 — Testing, E2E & Debugging Strategy

## What It Is

TracePilot AI enforces a **multi-layer test pyramid** where each layer tests real behavior without relying on paid APIs or slow live LLM calls for every commit:

1. **Unit tests (Vitest + Pytest):** Pure logic (`packages/monitoring`, `packages/validation`, `apps/web/src/tests`, `apps/ai-service/tests` with mocked `LLMProvider`).
2. **Integration tests (Supertest + real `tracepilot_test` PG & Redis):** `test:auth`, `test:rbac`, `test:logs`, `test:metrics`, `test:incidents`, `test:investigations`, `test:knowledge`, `test:mcp`, `test:assistant`, `test:notifications`.
3. **End-to-End browser tests (Playwright + real Chrome):** `tests/e2e/*.spec.ts` orchestrated by `scripts/run-e2e.mjs` on isolated ports (`4199`/`5199`) and isolated Redis prefix (`tp-e2e-*`).
4. **Targeted Live Acceptance:** Real `qwen3:4b` + CPU MiniLM + Mailpit verification on disposable workspaces (zero edits to existing user data).

---

## Actual Code Excerpt: Safe E2E Isolation Guard

From [scripts/run-e2e.mjs](file:///D:/TracePilot%20AI/scripts/run-e2e.mjs#L23-L27):

```js
const testDatabaseUrl = resolveTestDatabaseUrl();
const parsedDb = new URL(testDatabaseUrl);
if (parsedDb.port !== '5434' || parsedDb.pathname !== '/tracepilot_test') {
  throw new Error(`Refusing unsafe E2E target DB: ${parsedDb.port}${parsedDb.pathname}`);
}
```

**Explanation:** Before spawning anything, `run-e2e.mjs` refuses to run against `tracepilot_dev`! It also isolates rate-limit counters (`AUTH_RATE_LIMIT_PREFIX`), BullMQ queues (`BULLMQ_PREFIX`), and emails (`EMAIL_QUEUE_NAME`), and cleans up only its own disposable test user at shutdown.

---

## Real Debugging Lessons from This Repository

- **Windows Playwright bundled browser missing:** Set `executablePath` to system Chrome (`playwright.config.ts:4-13`).
- **`networkidle` hangs on `/system-status`:** That page polls `/readyz` continuously—use `waitUntil: 'domcontentloaded'`.
- **Combined Playwright E2E stall on Windows:** Running all 5 specs sequentially in one Electron/Node process can stall after `auth-lifecycle` on Windows; running specs individually (`-- workers=1`) isolates root causes cleanly without weakening assertions or timeouts.
- **Default npm registry mirror returning 404 on audit:** Override per-command with `--registry=https://registry.npmjs.org` without changing global npm config.
- **PowerShell `>` writes UTF-16LE:** Piping JSON with `>` breaks Node `JSON.parse()` unless UTF-8 is specified or stdout is parsed directly.

---

## Useful Commands

```powershell
# Static gates
npm run format:check
npm run typecheck
npm run lint
npm run lint:ai
npm run build

# Unit & integration tests (sequentially to avoid CPU/RAM contention)
npm run test:ai
npm run test:web -- --maxWorkers=1
npm run test:logs
npm run test:metrics
npm run test:incidents
npm run test:investigations
npm run test:knowledge
npm run test:mcp
npm run test:assistant
npm run test:notifications

# E2E
$env:E2E_SKIP_SCREENSHOTS="1"; npm run test:e2e
```

---

## Common Mistakes

1. **Claiming tests pass without running them in the current session.**
2. **Running 10 Vitest suites in parallel on a 16 GB laptop**, causing timeout flakes.
3. **Weakening assertions or inflating timeouts** to hide a genuine regression.

---

## Interview Questions & Answers

- **Beginner:** *Why mock the LLM provider in most automated tests?*  
  **Answer:** Real LLM inference is slow, non-deterministic, and GPU-heavy. Mock providers let you deterministically test retry paths, bad JSON, prompt-injection handling, and citation checks in milliseconds.
- **Intermediate:** *Why guard E2E scripts against running on `tracepilot_dev`?*  
  **Answer:** One wrong env var could pollute or delete real user/demo records; fail-fast URL validation guarantees test isolation.
- **Advanced:** *How do you test RAG quality beyond "HTTP 200"?*  
  **Answer:** Build a deterministic evaluation set spanning multi-doc queries, exact command lookups, pronoun follow-ups, missing-evidence (`count: 0`) queries, and heading-diversity checks; assert citation validity and zero hallucinated commands.
