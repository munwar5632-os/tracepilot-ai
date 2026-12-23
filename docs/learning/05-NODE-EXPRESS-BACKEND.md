# 05 — Node.js & Express Backend

## What It Is

`apps/api` is an **Express.js + TypeScript** server responsible for authentication, authorization, REST APIs, machine telemetry ingestion, internal MCP endpoints, Prometheus metrics, and Socket.IO realtime broadcasting.

---

## Why This Architecture? (Modular Separation)

Instead of dumping SQL queries inside route callbacks, every domain module in `apps/api/src/modules/<feature>/` separates concerns:
- **Routes** (`*.routes.ts`) — HTTP method, path, middleware order (auth → params validation → RBAC → body validation → controller).
- **Controller** (`*.controller.ts`) — Parse validated inputs, invoke service, format `{ success: true, data }`.
- **Service** (`*.service.ts`) — Business rules, transactions, audit logging, domain errors. **No Express `req`/`res`.**
- **Repository** (`*.repository.ts`) — Scoped SQL/Prisma queries (`WHERE workspace_id = $1`).

---

## Actual Code Excerpt: Middleware Ordering in `createApp()`

From [apps/api/src/app.ts](file:///D:/TracePilot%20AI/apps/api/src/app.ts#L39-L76):

```ts
  app.disable('x-powered-by');
  app.use(requestIdMiddleware);
  app.use(prometheusMetricsMiddleware);
  app.use(createRequestLogger(logger));
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.corsOriginsList.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
```

And right before the global JSON body parser:

```ts
  // Mount machine ingestion router before global body parser so it enforces its own size limit.
  if (ingestRouter) {
    app.use('/api/v1/ingest', ingestRouter);
  }

  app.use(express.json({ limit: env.REQUEST_BODY_LIMIT }));
```

**Explanation:** Order is everything in Express!
1. `requestIdMiddleware` runs first so *every* log line, error response, and Prometheus timer shares a correlation ID.
2. `ingestRouter` mounts **before** global `express.json()` so log/metric batches enforce their own tailored body limits and API-key checks.
3. `notFoundMiddleware` and `createErrorHandler(logger)` run **last** to turn every custom `AppError` into safe, structured JSON without leaking stack traces.

---

## Lifecycle #2 — Registering a Monitored Service

```mermaid
sequenceDiagram
  participant UI as React SPA
  participant API as Express Route + Middleware
  participant SVC as ServiceService
  participant POL as @tracepilot/monitoring
  participant DB as PostgreSQL

  UI->>API: POST /api/v1/workspaces/:ws/projects/:p/environments/:e/services
  API->>API: Auth JWT + requireWorkspaceAccess + requirePermission + Zod
  API->>SVC: createService(scope, payload)
  SVC->>POL: validateTargetUrl(targetUrl, policy)
  POL-->>SVC: Allowed / SSRF Denied
  SVC->>DB: INSERT services + audit_logs (transaction)
  DB-->>SVC: Saved service row
  SVC-->>UI: 201 Created { service }
```

---

## What Happens When Requests Fail?

- **Malformed JSON body:** `express.json()` throws a `SyntaxError` with `status: 400`, which `error-handler.ts` maps to `400 Request body contains malformed JSON.`
- **Domain errors:** Services throw `NotFoundError`, `ConflictError`, `ForbiddenError`, `ValidationError` — all mapped consistently by one centralized error handler.
- **Unexpected crashes:** Logged with `requestId` via Pino (`never console.log`), returned as generic `500` JSON with zero internal stack exposure.

---

## Common Mistakes

1. **Mounting `express.json()` before a webhook/ingestion route** that needs custom raw-body parsing or size limits.
2. **Putting Prisma calls inside controllers:** Makes business rules impossible to reuse from BullMQ workers or MCP endpoints.
3. **Forgetting `await` or `next(err)` in Express async handlers:** Can leave HTTP requests hanging until timeout.

---

## Practical Exercises

1. Inspect `apps/api/src/modules/health/health.routes.ts` and compare `/healthz` (liveness) vs. `/readyz` (readiness).
2. Trace a `POST` to `/api/v1/workspaces/:workspaceId/knowledge/documents` from `knowledge.routes.ts` → `knowledge.controller.ts` → `knowledge.service.ts`.
3. Send deliberately broken JSON (`'{"name": broken'`) to `/api/v1/auth/login` with `curl` and inspect the structured `400` response.

---

## Interview Questions & Answers

- **Beginner:** *What is the difference between `/healthz` and `/readyz`?*  
  **Answer:** `/healthz` reports whether the process itself is alive (fast, no external deps). `/readyz` checks critical dependencies (PostgreSQL, `pgvector`, Redis) to decide whether the instance can serve traffic.
- **Intermediate:** *Why does `app.ts` disable `x-powered-by` and mount `helmet()`?*  
  **Answer:** To remove server fingerprinting headers and apply secure HTTP defaults (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, etc.).
- **Advanced:** *How do you enforce SSRF protection when allowing users to register health-check URLs?*  
  **Answer:** Strictly allow `http:`/`https:`, reject embedded credentials, resolve DNS, block loopback/RFC1918/link-local (`169.254.169.254`) unless explicitly allow-listed for local dev, and re-validate on redirects (see `packages/monitoring/src/target-policy.ts`).
