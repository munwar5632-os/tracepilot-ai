# Contributing to TracePilot AI

Thank you for your interest in contributing to TracePilot AI. Contributions that improve reliability, security, documentation, test coverage, and developer experience are welcome.

## Development Approach & Scope

TracePilot AI is a **local-first** application monitoring and incident investigation platform designed to run on consumer hardware (16 GB RAM, 4 GB VRAM) with zero mandatory paid APIs or cloud credentials.

Please keep pull requests focused, avoid unnecessary dependencies, and preserve the boundary that core monitoring remains operational when `apps/ai-service` or Ollama is unavailable.

## Local Development Setup

### Prerequisites

- Node.js 22 LTS and npm 10+
- Docker Desktop (WSL2 on Windows)
- `uv` (manages Python 3.12 for `apps/ai-service`)
- Ollama with `qwen3:4b` (optional for AI features)

### Getting Started

```powershell
Copy-Item .env.example .env
npm install
uv sync --project apps/ai-service
npm run infra:up
npm run mail:up
npm run db:deploy
npm run db:generate
npm run dev:all
npm run health
```

Never commit `.env`, API keys, tokens, database dumps, or personal telemetry. Use placeholders in `.env.example` and synthetic test fixtures only.

## Engineering Conventions

- **Architecture:** Follow [AGENTS.md](AGENTS.md) for modular boundaries (`routes`, `controller`, `service`, `repository`, `validation`), strict TypeScript (`strict: true`), Zod input validation, and Pino structured logging (`no console.log`).
- **Security:** Maintain RBAC, workspace/project/environment isolation, SSRF checks, secret redaction, and read-only MCP boundaries.
- **Database:** Use additive Prisma migrations only. Never edit applied migrations or reset databases containing user records.
- **Python (`apps/ai-service`):** Target Python 3.12 managed exclusively via `uv`. Validate I/O boundaries with Pydantic v2 and lint with Ruff.

## Verification Before Opening a Pull Request

Run checks sequentially to avoid CPU and memory contention on local workstations:

```powershell
npm run format:check
npm run lint
npm run lint:ai
npm run typecheck
npm run build
npm run test:ai
npm run test:web -- --maxWorkers=1
```

For backend or database changes, also run the relevant integration suite (e.g., `npm run test:auth`, `npm run test:logs`, `npm run test:metrics`, `npm run test:incidents`, `npm run test:investigations`, `npm run test:knowledge`, `npm run test:mcp`, `npm run test:assistant`, `npm run test:notifications`).

For UI or workflow changes, run the relevant Playwright specification with `E2E_SKIP_SCREENSHOTS=1`.

## Submitting Changes

1. Fork the repository and create a descriptive feature or fix branch.
2. Keep commits logical and use Conventional Commits (for example, `fix(web): avoid double JSON encoding in credential requests`).
3. Describe the problem, root cause, changes made, and exact verification commands executed (never claim a test passed unless you ran it).
4. Note any remaining limitations or follow-up work honestly.

## Licensing Note

No open-source license file has been added to this repository yet. Until a license is chosen and committed by the repository maintainer, standard copyright rules apply to submitted and existing code.
