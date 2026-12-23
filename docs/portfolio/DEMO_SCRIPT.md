# Live Demo Script (5–7 Minutes)

1. **System Health (`http://127.0.0.1:5174/system-status`):** Show API, PostgreSQL, `pgvector v0.8.6`, Redis, FastAPI, and Ollama (`qwen3:4b`) all UP. Mention `GET /metrics` for Prometheus scraping.
2. **Monitoring, Logs & Metrics:** Walk through Monitoring Dashboard → Service Details → Live Logs (highlight secret redaction) → Metrics (`p50`/`p95`/`p99` quantiles).
3. **Incident & AI Investigation:** Open the preserved Orders API incident (`6ad13537-3b97-4b66-aa41-b52c01f10b6b`). Show the timeline, evidence snapshot, and the RAG-grounded investigation with clickable `E` telemetry citations and `K001–K003` runbook dialogs.
4. **Knowledge Base:** Open `/workspaces/:id/knowledge` to show indexed runbooks, chunk inspection, and hybrid RRF search.
5. **Conversational AI Assistant:** Open `/assistant`, send a question (e.g., *"What does the troubleshooting runbook recommend?"*), expand **Read-only MCP tools**, and show clickable citations and dark/light theme switching.
6. **Notification Center & Mailpit:** Click the header bell dropdown, open `/notifications`, show preferences under `/settings/security`, and open Mailpit (`http://127.0.0.1:8025`) to display delivered alert emails.
