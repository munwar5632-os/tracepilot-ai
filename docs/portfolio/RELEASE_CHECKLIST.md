# Release Readiness Checklist — TracePilot AI

## Completed & Verified
- [x] All 11 additive Prisma migrations applied to `tracepilot_dev` and `tracepilot_test`
- [x] `npm run typecheck`, `npm run lint` (`0` errors, `0` warnings), `npm run build` (`10.73s`), `npm run format:check`
- [x] `npm run lint:ai` (`0` errors) and `npm run test:ai` (`37/37` passed)
- [x] 13/13 backend integration suites passed against real PostgreSQL/Redis (`tracepilot_test`)
- [x] 12/12 frontend test files (`50/50` tests) passed
- [x] 5/5 Playwright E2E lifecycle specs verified passing
- [x] Live local `qwen3:4b` LangGraph investigation, MCP-assisted audit trail, 2-turn chat, and cold-MiniLM RAG (`K001`) verified
- [x] Live Mailpit `ALERT_NOTIFICATION` email delivery verified
- [x] Prometheus `GET /metrics` verified (`149.8 MB` RSS, low-cardinality labels)
- [x] Zero tracked `.env`, `node_modules/`, `.venv/`, `dist/`, `.log`, or `.tmp.json` files
- [x] Zero secrets detected in Git diff

## Open Items Before Any Public Production Deployment
- [ ] Choose and add an open-source `LICENSE` file (MIT or Apache-2.0 recommended)
- [ ] Review and remediate npm audit advisories (4 moderate, 5 high — notably breaking v4 upgrade for `zod` and `prisma` transitive `mysql2`)
- [ ] Add HNSW index on `knowledge_chunks.embedding` if scaling beyond small/medium runbook corpora
- [ ] Configure TLS, managed secrets, backups, and external SMTP in place of Mailpit
