# 04 — React Frontend Architecture

## What It Is

TracePilot AI's browser client (`apps/web`) is a **React 19 + TypeScript + Vite SPA** organized by domain feature (`src/features/<feature>/`).

---

## Why This Project Needs It

Users need real-time monitoring views, filterable log tables, latency charts, incident timelines, runbook search, and a multi-turn AI Assistant—without blocking the UI while local `qwen3:4b` inference runs in the background.

- **Documented stack (`AGENTS.md`):**
  - **TanStack Query** owns **server state** (fetching, caching, invalidating API responses).
  - **Zustand** holds minimal **client UI state** (theme, sidebar collapse, transient filters). Never duplicate API caches inside Zustand.
  - **React Hook Form + Zod** handles form validation cleanly.
  - **Tailwind CSS** + **Radix UI** primitives deliver accessible dark and light themes.

---

## Actual Feature Structure

```text
apps/web/src/
├── app/                 # Routing, AppLayout, providers
├── components/layout/   # Sidebar, Header, NotificationMenu
├── lib/api/client.ts    # Centralized fetch wrapper, JWT refresh, CSRF header
└── features/
    ├── auth/            # Login, register, verify email, forgot/reset password
    ├── workspaces/      # Workspaces, members, settings
    ├── projects/        # Projects list & ProjectDetailPage
    ├── monitoring/      # Services, health checks, dashboards
    ├── logs/            # LiveLogsPage, ingestion credentials, LogDetailDrawer
    ├── metrics/         # MetricsDashboardPage (Recharts)
    ├── incidents/       # IncidentsPage, timelines, rules
    ├── investigations/  # AI investigation detail & controls
    ├── knowledge/       # KnowledgePage (upload, hybrid search)
    ├── assistant/       # AssistantPage, SafeMarkdown, citations
    └── notifications/   # Notification bell dropdown & history page
```

---

## Actual Code Excerpt: Safe Markdown Without `dangerouslySetInnerHTML`

AI assistant responses and runbooks are **untrusted text** (susceptible to XSS or prompt injection). Instead of using `dangerouslySetInnerHTML`, [SafeMarkdown.tsx](file:///D:/TracePilot%20AI/apps/web/src/features/assistant/components/SafeMarkdown.tsx#L83-L103) splits fenced code blocks and parses lines strictly into React elements:

```tsx
export function SafeMarkdown({ content }: SafeMarkdownProps) {
  const blocks: ReactNode[] = [];
  const fenceSplit = content.split(/(```[\w-]*\n[\s\S]*?```)/g);

  fenceSplit.forEach((segment, segIdx) => {
    if (segment.startsWith('```') && segment.endsWith('```')) {
      const inner = segment.slice(3, -3);
      const newlineIdx = inner.indexOf('\n');
      const language = newlineIdx >= 0 ? inner.slice(0, newlineIdx).trim() : '';
      const code = newlineIdx >= 0 ? inner.slice(newlineIdx + 1) : inner;
      blocks.push(<CodeBlock key={`code-${segIdx}`} language={language} code={code} />);
      return;
    }
```

**Explanation:** Because React automatically escapes string children, even if an attacker injects `<script>alert(1)</script>` inside a log line that the LLM repeats, React renders harmless text instead of executing JavaScript. We also added `select-none` on the code-block header bar and `aria-hidden="true"` on the copy icon so copying responses never drags stray UI text along, and preserved ordered-list `start` numbering across broken blocks.

---

## Centralized API Client (`apps/web/src/lib/api/client.ts`)

Every feature API calls `apiRequest()`, which:
1. Attaches `Authorization: Bearer <accessToken>` when `auth: true`.
2. Sends `credentials: 'include'` and `x-tracepilot-csrf` for cookie-backed auth flows.
3. Automatically calls `JSON.stringify(options.body)` **once** when `options.body !== undefined`.
4. Handles transparent `401` refresh-token rotation and retries the failed request once.

---

## Dev-Only Routes & Navigation Safety

In [Sidebar.tsx](file:///D:/TracePilot%20AI/apps/web/src/components/layout/Sidebar.tsx#L164-L176), the `UI Preview` link is strictly gated behind `import.meta.env.DEV` so production Vite builds strip it out completely. And in `ProjectDetailPage.tsx`, the service monitoring card links directly to `/services`, `/monitoring`, `/logs`, `/metrics`, and `/incidents`.

---

## What Happens When Requests Fail?

- **401 Unauthorized:** `apiRequest` tries a single refresh; if refresh fails, user is redirected cleanly to `/login`.
- **Network / 5xx error:** TanStack Query surfaces an error state with retry affordance; components never silently show fake data.
- **Empty data:** Every list view renders a dedicated empty state (e.g., `No notifications yet`).

---

## Common Mistakes

1. **Passing `JSON.stringify(...)` into `apiRequest`:** Causes double JSON encoding (`logs.api.ts` bug we fixed!). Pass plain JS objects.
2. **Assuming nested query data is defined on initial render:** Always guard optional API fields (e.g., `data?.unreadCount ?? 0`) so tests and loading frames never crash.
3. **Using `dangerouslySetInnerHTML` for LLM Markdown:** Opens instant stored/reflected XSS holes from untrusted log telemetry.

---

## Practical Exercises

1. Open `apps/web/src/lib/api/client.ts` and trace how concurrent `401` responses share a single refresh promise.
2. Inspect `apps/web/src/tests/assistant-ui.test.tsx` and write a small test case verifying `SafeMarkdown` escapes `<img src=x onerror=alert(1)>`.
3. Run `npm --workspace=@tracepilot/web run build` and observe Vite's code-split chunks (`vendor-charts`, `vendor-radix`, per-page chunks).

---

## Interview Questions & Answers

- **Beginner:** *Why use TanStack Query instead of `useEffect` + `useState` for API calls?*  
  **Answer:** TanStack Query gives caching, deduplication, background refetching, loading/error states, abort signals, and cache invalidation automatically.
- **Intermediate:** *How do you safely render Markdown generated by an LLM?*  
  **Answer:** Render directly to React AST/elements without `dangerouslySetInnerHTML`, validate URL schemes for links, and treat all model output as untrusted input.
- **Advanced:** *How does bundle splitting improve TracePilot's dashboard load performance?*  
  **Answer:** Lazy-loading heavy pages (charts, logs, assistant) and separating vendor chunks (`vendor-charts` ~395 kB, `vendor-react` ~246 kB) keeps initial login/overview downloads small while letting browsers cache vendor libraries independently.
