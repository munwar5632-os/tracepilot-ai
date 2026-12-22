# Frontend Architecture (Phase 3A, 3B & 3C)

This document describes TracePilot AI's React + TypeScript + Vite frontend (`apps/web`), design system, theme architecture, routing, state management, performance optimizations, testing setup, live authentication integration, and multi-workspace developer console. See [frontend-authentication.md](frontend-authentication.md) for token lifecycle and [frontend-workspace-management.md](frontend-workspace-management.md) for workspace context, permissions, and query key isolation.

---

## 1. Folder Structure (`apps/web/src/`)

```text
apps/web/
├── public/
│   └── favicon.svg                 # Mint-green telemetry pulse favicon
├── src/
│   ├── app/
│   │   ├── layouts/
│   │   │   ├── AppLayout.tsx       # Collapsible sidebar + top bar + main content
│   │   │   ├── AuthLayout.tsx      # Centered card layout for Phase 3B auth routes
│   │   │   └── PublicLayout.tsx    # Minimal public header layout
│   │   ├── providers/
│   │   │   └── AppProviders.tsx    # QueryClient, TooltipProvider, Theme sync, Toaster
│   │   └── router/
│   │       ├── AppRouter.tsx       # Centralized lazy-loaded route definitions
│   │       └── nav-config.ts       # Sidebar & command palette config (4 sections)
│   ├── assets/
│   │   └── brand/
│   │       └── TracePilotLogo.tsx  # TracePilotIcon & TracePilotWordmark SVGs
│   ├── components/
│   │   ├── data-display/           # StatusBadge, DataTable, PaginationControls, CopyButton
│   │   ├── feedback/               # EmptyState, ErrorState, LoadingState, PermissionDenied, ErrorBoundary
│   │   ├── forms/                  # SearchInput
│   │   ├── layout/                 # Sidebar, MobileNavDrawer, TopBar, CommandPalette, AccountMenu,
│   │   │                           # NotificationMenu, ThemeToggle, ContextSelectors, PageHeader, SectionHeader
│   │   └── ui/                     # Accessible Radix/shadcn-style primitives (Button, Input,
│   │                               # PasswordInput, Textarea, Label, Select, Checkbox, Switch, Badge,
│   │                               # Avatar, Tooltip, DropdownMenu, Dialog, ConfirmDialog, Tabs,
│   │                               # Separator, Breadcrumb, Skeleton, Spinner, Toast)
│   ├── lib/
│   │   ├── api/readiness.ts        # Live /readyz fetch (supports HTTP 200 and 503)
│   │   ├── query/query-client.ts   # TanStack Query client + workspace-scoped queryKeys factory
│   │   ├── env.ts                  # VITE_* public env accessor
│   │   └── utils.ts                # cn() class merge helper
│   ├── pages/
│   │   ├── dev/UiPreviewPage.tsx   # DEV-only preview (dead-code eliminated in production)
│   │   ├── OverviewPage.tsx        # Honest console landing page (zero mock metrics)
│   │   ├── SystemStatusPage.tsx    # Live backend readiness monitor
│   │   ├── UpcomingPage.tsx        # Planned route placeholder
│   │   └── NotFoundPage.tsx        # 404 view
│   ├── stores/
│   │   └── ui-store.ts             # Zustand UI state (theme, sidebarCollapsed, drawer, palette, toasts)
│   ├── styles/
│   │   └── tokens.css              # Dark charcoal & light theme CSS custom properties
│   ├── tests/                      # Vitest + React Testing Library test suites
│   ├── App.tsx
│   ├── index.css                   # Tailwind v4 + @theme token mappings + reduced motion
│   └── main.tsx
├── vite.config.ts                  # Alias @, envDir root, vendor chunk splitting
└── vitest.config.ts                # jsdom test environment
```

---

## 2. Design Tokens & Theme System

- **Typography Scale (Phase 3B polish):** Page headings `26px`, section headings `19px`, card headings `15.5px`, body/navigation/input text `14px`, secondary text `13px`. Higher-contrast dark palette (`#F8FAFC` primary, `#A8B5C8` secondary, `#7F8FA6` muted).
- **Dark theme (default):** Charcoal canvas (`#0B0D10`), surface (`#111419`), elevated (`#171B22`), hairline borders (`#232832` / `#323946`), mint brand accent (`#34D399`), purple AI accent (`#A78BFA`).
- **Light theme:** Crisp slate canvas (`#F8FAFC`), white surface (`#FFFFFF`), high-contrast mint (`#059669`) and purple (`#7C3AED`) accents for WCAG AA legibility.
- **Status Tokens:** Every `StatusBadge` (`healthy`, `degraded`, `unhealthy`, `unknown`, `pending`, `critical`, `resolved`) pairs color with an icon and text label.
- **Theme Switching:** Controlled by `useUiStore.theme` and synced onto `document.documentElement.classList` (`.dark` / `.light`). Persisted strictly as non-sensitive JSON under `tracepilot-ui-prefs`.

---

## 3. State Management Rules

| Layer | Library | Responsibility |
| --- | --- | --- |
| Server State | **TanStack Query** | Live `/readyz` checks; future auth, workspaces, projects, services, logs, incidents. Uses centralized `queryKeys` factory. |
| Client UI State | **Zustand** | `theme`, `sidebarCollapsed`, `mobileNavOpen`, `commandPaletteOpen`, transient `toasts`. |
| Persistence | `localStorage` (`tracepilot-ui-prefs`) | **ONLY** `theme` and `sidebarCollapsed`. Never stores access tokens, refresh tokens, passwords, or session info. |

---

## 4. Routing & Code Splitting

- All page components are loaded via `React.lazy()` wrapped in `<Suspense fallback={<RouteFallback />}>`.
- `/dev/ui-preview` is conditionally mounted inside `import.meta.env.DEV ? lazy(...) : null`, so Vite dead-code eliminates it completely from production bundles.
- Vite `build.rollupOptions.output.manualChunks` splits vendor dependencies (`vendor-react`, `vendor-router`, `vendor-query`, `vendor-radix`, `vendor-icons`, `vendor-zod`) without raising `chunkSizeWarningLimit`.

---

## 5. Responsive Behavior & Accessibility

- **Desktop (`>= 1024px`):** Persistent collapsible sidebar (`240px` expanded / `68px` collapsed with tooltips) and `60px` sticky top header. Designed cleanly for `1366x768`, `1440px`, and `1920px`.
- **Tablet & Mobile (`< 1024px`):** Slide-over Radix Dialog navigation drawer; context selectors collapse cleanly on narrower viewports; tables scroll horizontally inside contained wrappers (`overflow-x-auto`).
- **Keyboard & Focus:** `Ctrl+K` / `Cmd+K` opens the Command Palette; `ArrowUp` / `ArrowDown` / `Enter` navigate; `Escape` dismisses; Radix Dialogs trap and restore focus on close; `prefers-reduced-motion: reduce` disables transitions and animations.

---

## 6. Authentication Integration (Phase 3B — Implemented)

Implemented in `apps/web/src/features/auth/` and `apps/web/src/lib/api/` (detailed diagrams in [frontend-authentication.md](frontend-authentication.md)):

1. JWT `accessToken` lives **in non-persistent Zustand memory only** — never in `localStorage`, `sessionStorage`, `IndexedDB`, or URLs.
2. `HttpOnly` refresh cookies (`tp_refresh`) sent with `credentials: 'include'` and `X-TracePilot-CSRF: 1` on auth/state-changing requests.
3. **Single-flight refresh** per tab + **Web Locks API** (`tracepilot-auth-refresh`) cross-tab coordination + `BroadcastChannel` (`tracepilot-auth-events`, zero tokens broadcast) + `sessionEpoch` abort guard on logout.
4. Safe internal redirects via `getSafeRedirectPath`, `ProtectedRoute`, `PublicOnlyRoute`, and `VerifiedEmailRoute`.
5. `queryClient.clear()` executed on logout and account switch; workspace queries gated on verified email.
6. `#token=` fragments read once into React memory on `/verify-email` and `/reset-password`, immediately stripped via `window.history.replaceState`, and submitted strictly via `POST`.
7. Standardized local development hostnames (`http://127.0.0.1:5174` / `http://127.0.0.1:4100`).

---

## 7. Testing & Local Development Preview

- **Dev preview URL (local dev server only):** `http://127.0.0.1:5174/dev/ui-preview`
- **Live system status URL:** `http://127.0.0.1:5174/system-status`
- **Unit & component tests:** `npm run test:web` (Vitest + React Testing Library + jsdom)
- **End-to-end tests:** `npm run test:e2e` (Playwright + local Chrome/Edge against isolated `4199`/`5199` servers, `tracepilot_test`, isolated BullMQ queue, and Mailpit)
- **Screenshots:** `docs/screenshots/phase-3a/` (7 shell captures), `docs/screenshots/phase-3b/` (12 auth lifecycle captures), and `docs/screenshots/phase-3c/` (17 workspace, project, environment, member, audit log, viewer, and mobile captures)


## Phase 8B investigation interface

The `features/investigations` feature owns typed API calls, lifecycle controls, history and result pages. The existing incident details dialog renders the latest and previous investigations. The intelligence navigation redirects to the selected environment's history. All query keys include the authenticated user and scope; full analysis data is always read through the API's permission-aware endpoint. Scoped Socket.IO invalidations and bounded active polling keep progress current without requesting inference again.

The result page shows the incident summary, supported facts, categorical confidence hypotheses, alternatives, recommended checks and limitations. Citation controls open the preserved sanitized snapshot; related telemetry queries use historical windows when available. React text rendering prevents generated HTML or commands from running. Material generated by the local model remains advisory.
