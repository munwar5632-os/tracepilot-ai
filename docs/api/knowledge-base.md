# Knowledge API (Phase 9A)

All public endpoints use `/api/v1/workspaces/:workspaceId/knowledge`, a verified authenticated session, and workspace membership. The API validates the workspace, optional project and optional service together. A service requires its parent project. PostgreSQL enforces compound foreign keys as a second layer.

## Permissions

ADMIN has READ, CREATE, UPDATE, REINDEX, ARCHIVE and SEARCH. DEVELOPER has READ, SEARCH, CREATE and UPDATE. VIEWER has READ and SEARCH for ready versions only. Every result and chunk is scoped to the authorized workspace. An explicitly requested historical ready version remains accessible to authorized members even after its document is archived.

| Method | Relative path | Purpose |
|---|---|---|
| POST | /documents | Create or deduplicate sanitized content |
| POST | /upload | UTF-8 Markdown/text, Base64 encoded |
| GET | /documents | List active documents (up to 100) |
| GET | /documents/:documentId | Details and indexing state |
| GET | /documents/:documentId/status | Current status |
| PUT | /documents/:documentId | New content version |
| GET | /documents/:documentId/versions | Version history (up to 100) |
| GET | /documents/:documentId/versions/:versionId/chunks | Preserved chunks for a ready version |
| POST | /documents/:documentId/reindex | Administrator retries/reindexes latest content |
| POST | /documents/:documentId/archive | Administrator archives the document |
| POST | /search | Semantic, keyword or hybrid retrieval |
| POST | /incidents/:incidentId/search | Hybrid retrieval from authorized incident evidence |

Create accepts title, content, optional description, category, tags, projectId, serviceId, sourceType (markdown, text, paste), and originalFilename. Upload accepts `{metadata, base64}` with the same metadata and canonical Base64 payload. The UTF-8 limit is 120,000 bytes and 60,000 characters. Invalid encodings, unsupported filenames, empty content and mismatched scopes are rejected. No file paths or URLs are read. The API returns a durable PENDING record, even when Redis is temporarily unavailable. Content updates accept `{content}`; create-time classification metadata remains stable in Phase 9A.

Index states are PENDING, PROCESSING, READY, FAILED and ARCHIVED. The latest request state and activeVersionId are distinct, allowing a previous READY version to remain searchable during replacement. Status and version details expose timestamps, attempts and safe failure category. No public endpoint returns embedding arrays.

Search accepts `{query, mode, limit, projectId?, serviceId?, category?, tag?}`, with a maximum query length of 1,000 characters and result limit of 20. Scope includes workspace-wide runbooks plus applicable project/service docs. Semantic retrieval uses normalized vectors and cosine similarity, keyword uses tsvector and ranked terms, hybrid fuses independent candidate ranks. Results carry chunkId, documentId, versionId, title, heading, text, metadata, rank, semanticSimilarity, keywordScore and hybrid rank details. Empty candidates yield an empty result. The API never generates answers or changes incident state.

## Local PowerShell demonstration

Use a verified authorized Demo workspace account and access token in the current shell. Start the existing services with `npm run infra:up`, `npm run dev`, and `npm run dev:ai` in separate terminals. Local API port is 4100 and FastAPI port is 8101. The service URLs follow environment configuration.

```powershell
$env:KNOWLEDGE_DEMO_WORKSPACE_ID = '<authorized-demo-workspace-uuid>'
$env:KNOWLEDGE_DEMO_TOKEN = '<access-token>'
$base = "http://127.0.0.1:4100/api/v1/workspaces/$env:KNOWLEDGE_DEMO_WORKSPACE_ID/knowledge"
$headers = @{Authorization = "Bearer $env:KNOWLEDGE_DEMO_TOKEN"}
npm run knowledge:seed
Invoke-RestMethod "$base/documents" -Headers $headers
Invoke-RestMethod "$base/documents/<id>/status" -Headers $headers
foreach ($mode in @('semantic','keyword','hybrid')) {
    Invoke-RestMethod "$base/search" -Method Post -Headers $headers -ContentType 'application/json' -Body (@{query='PostgreSQL pool connection timeout';mode=$mode;limit=5} | ConvertTo-Json)
}
npm run knowledge:evaluate
Invoke-RestMethod "$base/incidents/6ad13537-3b97-4b66-aa41-b52c01f10b6b/search" -Method Post -Headers $headers
```

For the authenticated internal model readiness probe, use the existing environment token without printing it:

```powershell
node -e "require('dotenv').config({path:'.env'}); fetch(process.env.AI_SERVICE_URL+'/api/v1/knowledge/ready',{headers:{'X-Internal-Service-Token':process.env.AI_INTERNAL_API_KEY}}).then(r=>r.json()).then(console.log)"
```

Ready response reports model, 384 dimensions, sequence length 256 and CPU device. Internal `/embed` and `/index` require the same service token. They return vectors only to authenticated internal callers. Model loading is lazy and offline from the local Hugging Face cache. If the exact model is missing, run an explicitly authorized download of only that model with the uv-managed environment, then restart FastAPI.

The seed requires a loopback HTTP endpoint and an authorized workspace named Demo, and does not create documents automatically in other workspaces. It is idempotent by sanitized checksum and scope. Evaluation uses 24 independently labeled test queries and the actual stored vectors; see development progress for results.

## Phase 9B workspace interface and version content

The desktop Knowledge Base is available at `http://127.0.0.1:5174/workspaces/:workspaceId/knowledge`. It includes document search, version and chunk inspection, Markdown/text file import, editing, reindexing and archive controls governed by the existing role matrix. The browser polls only while a document is pending or processing.

`GET /documents/:documentId/versions/:versionId` returns the sanitized content and status of one authorized version. The same ready-only rule applies to viewers. The UI uses this endpoint to edit the latest source content without reconstructing it from overlapping chunks.
