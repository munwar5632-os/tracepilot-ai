# 03 — TypeScript Fundamentals in TracePilot AI

## What Strict TypeScript Gives You

TypeScript adds compile-time type checking on top of JavaScript. Across every workspace in TracePilot AI, `strict: true` catches `null`/`undefined` bugs, invalid property names, and contract drift **before code ever runs**.

---

## Why Runtime Validation Still Matters (TypeScript ≠ Runtime Safety)

TypeScript types disappear when `tsc` compiles `.ts` to `.js`. Any HTTP request body, query string, environment variable, or JSON response from Ollama is **`unknown` at runtime**. That is why TracePilot pairs TypeScript with **Zod** (`packages/validation/`).

---

## Actual Code Excerpt: Shared Zod Schema + Inferred Type

From [packages/validation/src/knowledge.ts](file:///D:/TracePilot%20AI/packages/validation/src/knowledge.ts#L37-L50):

```ts
export const knowledgeSearchInput = z
  .object({
    query: z.string().trim().min(1).max(1000),
    projectId: id.optional(),
    serviceId: id.optional(),
    category: z.string().max(80).optional(),
    tag: z.string().max(60).optional(),
    mode: z.enum(['semantic', 'keyword', 'hybrid']).default('hybrid'),
    limit: z.coerce.number().int().min(1).max(20).default(5),
  })
  .strict();
export const knowledgeVersionInput = z.object({ content: z.string().min(1).max(60000) }).strict();
export type KnowledgeDocumentInput = z.infer<typeof knowledgeDocumentInput>;
export type KnowledgeSearchInput = z.infer<typeof knowledgeSearchInput>;
```

**Explanation:**
1. `.strict()` rejects unexpected keys so attackers or buggy clients cannot sneak extra fields through.
2. `z.coerce.number()` safely parses numeric strings from query params while still rejecting floats or values outside `1..20`.
3. `z.infer<typeof knowledgeSearchInput>` generates the TypeScript type directly from the Zod schema—**single source of truth**, zero duplication.

---

## Actual Code Excerpt: Real Bug Caught by Checking Types vs. Serialization

In `apps/web/src/lib/api/client.ts:110`, the shared HTTP client expects `options.body` to be a JS object (it calls `JSON.stringify(options.body)` internally):

```ts
body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
```

During real-world testing, `apps/web/src/features/logs/api/logs.api.ts:96` had mistakenly passed `body: JSON.stringify({ name, scopes })`, causing **double JSON encoding** (`"\"{\\\"name\\\":...}\""`), which Express rejected with `"Request body contains malformed JSON."`. Passing `{ name, scopes }` directly fixed it—and a Vitest regression test (`apps/web/src/tests/logs-api.test.ts`) now guarantees it stays fixed.

---

## Discriminated Unions & Explicit Contracts

Across `packages/shared-types/` and `packages/monitoring/`, TracePilot uses literal union types such as:
- `mode: 'semantic' | 'keyword' | 'hybrid'`
- `serviceStatus: 'UNKNOWN' | 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'PAUSED'`
- `incidentSeverity` and `notificationType`

When combined with `switch` or exhaustive checks, TypeScript immediately flags any unhandled case if you add a new status or event type.

---

## What Happens When Type Safety Is Weakened?

Using `any` or blind `as Foo` casts hides real runtime mismatches (like passing a string where an object is expected). `AGENTS.md` forbids `any` unless justified inline.

---

## Common Mistakes

1. **Trusting `res.json()` directly:** Casts like `await res.json() as User` do zero runtime verification; prefer parsing external responses with Zod (see `embedResponse.parse(...)` in `apps/api/src/modules/knowledge/knowledge.service.ts:435`).
2. **Writing types separately from Zod schemas:** Always derive types with `z.infer<typeof schema>`.
3. **Forgetting `.strict()` on update/create payloads:** Allows mass-assignment style bugs if someone sends fields like `role` or `workspaceId`.

---

## How to Debug Type Errors

- Run `npm run typecheck` from the repo root to rebuild shared packages and typecheck `api`, `worker`, and `web`.
- Read the *first* compiler error first; later errors are often cascades.
- If importing a `.ts` file inside `apps/api` or `apps/worker` (ESM), use `.js` extension in relative imports (e.g., `./knowledge.validation.js`).

---

## Practical Exercises

1. Inspect `apps/web/src/tests/logs-api.test.ts` and see how it prevents double-stringification regressions.
2. Add a temporary invalid field inside a local call to `knowledgeSearchInput.parse(...)` in a Vitest scratch test and observe the exact Zod error message.
3. Explain why `apps/api/src/modules/knowledge/knowledge.validation.ts` uses `.refine(...)` to validate that embedding vectors are length 384 and normalized to unit length.

---

## Interview Questions & Answers

- **Beginner:** *Why do you need Zod if you already use TypeScript?*  
  **Answer:** TypeScript checks types at compile time only; Zod validates untrusted runtime JSON from users, APIs, env vars, and LLMs.
- **Intermediate:** *What does `z.infer<typeof schema>` do?*  
  **Answer:** It extracts the static TypeScript type straight from the runtime validator so they can never drift apart.
- **Advanced:** *What real bug can happen when an HTTP client wrapper types `body` as `unknown` instead of a stricter serializable type?*  
  **Answer:** Callers can accidentally pass a pre-stringified JSON string (`JSON.stringify(...)`), resulting in double-encoded JSON over the wire—exactly the bug we fixed in `logs.api.ts`.
