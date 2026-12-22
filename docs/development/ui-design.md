# UI Design System & Frontend Architecture

TracePilot AI targets a crisp, high-signal, developer-focused SaaS aesthetic inspired by **Linear, Vercel, Grafana, Sentry, and Datadog** — with an original dark-first visual identity built around **charcoal surfaces, subtle hairline borders, mint green brand accents, and purple AI investigation accents**.

> **Phase 3A Status:** Design tokens (dark & light themes), TracePilot SVG branding/favicon, responsive collapsible app shell, command palette (`Ctrl+K`/`Cmd+K`), core Radix/shadcn-style UI primitives, redesigned `/system-status`, and dev-only `/dev/ui-preview` are **implemented and verified**. Screenshots live under [docs/screenshots/phase-3a/](../screenshots/phase-3a/). See [frontend-architecture.md](../architecture/frontend-architecture.md) for implementation details.

---

## 1. Visual Identity & Color Tokens

Both **Dark Theme (default)** and **Light Theme** are supported via CSS custom properties in Tailwind + shadcn/ui.

### 1.1 Surface & Border Tokens

| Token | Dark Theme | Light Theme | Usage |
| --- | --- | --- | --- |
| `--bg-canvas` | `#0B0D10` | `#F8FAFC` | Main app background |
| `--bg-surface` | `#111419` | `#FFFFFF` | Cards, panels, sidebar |
| `--bg-elevated` | `#171B22` | `#F1F5F9` | Modals, dropdowns, hovered rows |
| `--border-subtle` | `#232832` | `#E2E8F0` | Card/layout hairline borders |
| `--border-strong` | `#323946` | `#CBD5E1` | Active inputs, focus dividers |
| `--text-primary` | `#F1F5F9` | `#0F172A` | Headings, primary data |
| `--text-secondary` | `#94A3B8` | `#475569` | Labels, metadata, timestamps |
| `--text-muted` | `#64748B` | `#64748B` | Placeholders, subtle hints |

### 1.2 Brand & Semantic Status Tokens

| Token | Hex (Dark Primary) | Usage |
| --- | --- | --- |
| `--brand-mint` | `#34D399` | Primary CTA, active nav indicator, brand mark |
| `--brand-mint-soft` | `rgba(52, 211, 153, 0.12)` | Active nav / positive pill background |
| `--ai-purple` | `#A78BFA` | AI Investigation panel, citations, agent steps, AI badges |
| `--ai-purple-soft` | `rgba(167, 139, 250, 0.14)` | AI hypothesis cards & callouts |
| `--status-healthy` | `#22C55E` | Healthy services, `UP`, `RESOLVED` |
| `--status-warning` | `#F59E0B` | `DEGRADED`, `WARNING`, `ACKNOWLEDGED`, latency spikes |
| `--status-critical` | `#EF4444` | `DOWN`, `CRITICAL`, `OPEN`, error spikes |
| `--status-info` | `#38BDF8` | Neutral events, `INFO` logs, informational banners |

---

## 2. Typography & Spacing

- **Primary UI Font:** `Inter` (clean legibility at dense dashboard sizes).
- **Monospace Data Font:** `JetBrains Mono` (logs, correlation IDs, timestamps, HTTP codes, JSON payloads, metric numbers with `font-variant-numeric: tabular-nums`).
- **Spacing Scale:** 4 px base grid (`4, 8, 12, 16, 20, 24, 32, 48 px`).
- **Radius:** Subtle crisp corners (`6px` buttons/inputs, `8px` cards, `10px` modals).
- **Motion:** Restrained 150–200 ms ease transitions; skeleton shimmer; live indicator pulse; honor `prefers-reduced-motion`.

---

## 3. Global App Shell & Navigation

```text
+-------------------------------------------------------------------+
| Top Bar: Project Switcher | Env Filter | Search (Ctrl+K) | AI Status | Bell | User |
+------------------+------------------------------------------------+
| Sidebar          | Main Content Area (Responsive Grid)            |
| - Overview       |                                                |
| - Projects       |  [Page Header + Actions]                       |
| - Services       |  [KPIs / Charts / Tables / Split Panels]       |
| - Incidents      |                                                |
| - Live Logs      |                                                |
| - Metrics        |                                                |
| - AI Assistant   |                                                |
| - Knowledge Base |                                                |
| - Notifications  |                                                |
| - Settings       |                                                |
|                  |                                                |
| [Theme Toggle]   |                                                |
+------------------+------------------------------------------------+
```

- **AI Status Pill** in top bar always shows real status (`AI Online`, `AI Degraded`, `AI Offline`) so users immediately know when Ollama is not running.
- **Demo Badge** clearly marks any project where `isDemo: true`.

---

## 4. Page Inventory

| Route | Nav Label | Purpose |
| --- | --- | --- |
| `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email` | Auth | Clean centered card layouts with inline Zod validation |
| `/` | Overview | KPI strip (Uptime, Active Incidents, Error Rate, p95 Latency), Service Health Grid, Error-Rate Chart, Recent Incidents, Live Status Feed |
| `/projects` | Projects | Workspace cards, create project dialog, member counts, demo flag |
| `/services` | Services | Service table (status, uptime 24h, latency, interval), dependency map view, register service drawer, API key modal |
| `/services/:serviceId` | Service Detail | Probe latency chart, uptime bars, recent checks, dependency edges, scoped logs/metrics |
| `/incidents` | Incidents | Filterable inbox (`OPEN`/`ACKNOWLEDGED`/`INVESTIGATING`/`RESOLVED`, severity), bulk triage |
| `/incidents/:incidentId` | Incident Investigation | Flagship investigation workspace (detailed below) |
| `/logs` | Live Logs | Streaming pause/resume terminal-style structured log viewer, level/service/correlationId/text filters, expandable JSON detail drawer |
| `/metrics` | Metrics | Time-range selector (`15m`, `1h`, `6h`, `24h`, `7d`), request volume, error rate, latency percentiles, CPU/memory Recharts graphs |
| `/ai-assistant` | AI Assistant | Workspace-scoped conversational assistant citing incidents, logs, and runbooks |
| `/knowledge-base` | Knowledge Base | Drag-and-drop upload (`.md`, `.txt`, `.pdf`), ingestion status table, semantic search tester |
| `/notifications` | Notifications | Unread/all notification feed, quick jump to incidents, mark read |
| `/settings` | Settings | Profile, active sessions, project members/RBAC, environments, retention policies, notification preferences, audit logs |

---

## 5. Flagship Screen: Incident Investigation (`/incidents/:incidentId`)

```text
+-----------------------------------------------------------------------+
| [ALERT BANNER] CRITICAL · OPEN · payments-api · Opened 14m ago · x7  |
| Actions: [Acknowledge] [Resolve] [Run AI Investigation] [Add Note]   |
+-----------------------------------+-----------------------------------+
| LEFT COLUMN (60%)                 | RIGHT COLUMN (40%) — Purple Accent|
|                                   |                                   |
| 1. API Error-Rate & Latency Chart | AI Investigation Panel            |
|    (Recharts + incident marker)   | - Confidence badge & model info   |
|                                   | - Executive summary               |
| 2. Service Health Table           | - Probable causes (ranked cards)  |
|    (Target + dependent services)  |   each with clickable evidence    |
|                                   | - Uncertainty / missing data box  |
| 3. Evidence Timeline              | - Suggested next steps (risk tag) |
|    (Open -> Repeats -> AI -> Note)| - Tool execution trace accordion  |
|                                   | - Citations (RAG runbook links)   |
| 4. Related Logs (Filtered)        |                                   |
|    (Click logId to highlight)     | [Follow-up Chat Input + Send]     |
+-----------------------------------+-----------------------------------+
```

- When AI is offline, the right column displays a clear, non-blocking degraded state card while all left-column charts, health tables, timeline events, and logs stay fully interactive.

---

## 6. Component Hierarchy & State Strategy

- `src/components/ui/` — shadcn/ui primitives (Button, Badge, Card, Dialog, Sheet, Table, Tabs, Skeleton, Toast, Tooltip).
- `src/components/layout/` — AppShell, Sidebar, TopBar, ProjectSwitcher, ThemeToggle.
- `src/components/charts/` — TimeSeriesChart, ErrorRateChart, LatencyChart, UptimeBar.
- `src/features/<domain>/` — Domain-specific components, TanStack Query hooks, and types.
- **State Rules:**
  - Server data → **TanStack Query** (invalidated selectively by Socket.IO events).
  - Minimal global UI state → **Zustand** (`theme`, `sidebarCollapsed`, `selectedProjectId`, `selectedEnvironment`).
  - Form state → **React Hook Form** + **Zod**.

---

## 7. Responsive Behavior & Accessibility

- **Desktop (`>= 1280px`):** Fixed 240px sidebar + 2-column split on Incident Investigation screen.
- **Tablet (`768px–1279px`):** Collapsible icon sidebar + stacked Investigation columns.
- **Mobile (`< 768px`):** Slide-over drawer navigation, horizontally scrollable tables, single-column KPI grid.
- **Required UX States on Every View:** Skeleton loading state, helpful empty state with CTA, actionable error state with retry button, toast feedback for mutations.
- **Accessibility:** Keyboard navigable menus/modals, visible focus rings, ARIA labels on icon buttons and status badges (never rely on color alone — pair color with icon/text label), WCAG AA contrast.
