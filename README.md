# OpsPilot — Human-in-the-Loop AI Operations & Refund Copilot

OpsPilot is a local-first customer operations platform that pairs **read-only AI triage** with **durable PostgreSQL LangGraph checkpoints**, **RBAC-gated human approvals**, and **transactional `SELECT ... FOR UPDATE` database writes** over MCP.

<!--
Uncomment once captures are added to docs/screenshots/:
![Login](docs/screenshots/01-login.png)
![Overview](docs/screenshots/02-overview-porcelain.png)
![Decision Drawer](docs/screenshots/03-decision-drawer.png)
![3D System Lab](docs/screenshots/04-3d-system-lab.png)
-->

## Key Engineering Guarantees

- **Read-Only AI Triage Allowlist:** The Pydantic AI triage agent is restricted via `MCP(..., allowed_tools=["get_order", "get_customer_history", "get_refund_policy"])`. Write tools (`issue_refund`, `create_replacement_order`) are never exposed to the LLM.
- **Crash-Resilient Checkpoints:** Human approvals pause inside LangGraph `interrupt()` backed by `AsyncPostgresSaver` in PostgreSQL 18, surviving `opspilot-api` container restarts.
- **Transactional Write Locking & `409 Conflict` Guard:** Deterministic Python executes approved writes through MCP using `SELECT ... FOR UPDATE` inside an `asyncpg` transaction, preventing double refunds and returning HTTP `409` on concurrent or duplicate decisions.
- **Idempotent Ticket Submission:** `POST /tickets/run` supports `Idempotency-Key` / `idempotency_key` deduplication via `idempotency_requests`, returning `X-Idempotent-Replay: true` on completed replays and `409` on in-flight or cross-user reuse.
- **Origin CSRF Defense & Signed `HttpOnly` Cookies:** Cookie-authenticated mutations validate `Origin` / `Referer` against `ALLOWED_ORIGINS`, and `opspilot_session` is an HMAC-SHA256 signed `HttpOnly`, `SameSite=Lax` cookie (`scrypt` password hashes in `app_users`).
- **Zero Secrets in Container Images:** `.env` is excluded via `.dockerignore` and never copied into images; `opspilot-web` receives only `INTERNAL_API_URL`.

## Architecture & Request Flow

```text
Browser (127.0.0.1:3000)
   │  /api/backend/* (runtime proxy + Cookie / Set-Cookie forwarding)
   ▼
Next.js Web (opspilot-web :3000) ──► FastAPI + LangGraph (opspilot-api :8000)
                                          │                    │
                                          │ read/write         │ Streamable HTTP
                                          ▼                    ▼
                               PostgreSQL 18 (:5432) ◄── MCP Server (opspilot-mcp-server :8001)
```

| Service | Container | Host Binding | Internal URL |
| --- | --- | --- | --- |
| `web` | `opspilot-web` | `127.0.0.1:3000` | `http://web:3000` |
| `api` | `opspilot-api` | `127.0.0.1:8000` | `http://api:8000` |
| `mcp` | `opspilot-mcp-server` | `127.0.0.1:8001` | `http://mcp:8001/mcp` |
| `postgres` | `opspilot-db` | `127.0.0.1:5432` | `postgresql://...@postgres:5432/opspilot` |

## RBAC Permission Matrix

| Capability | `support_agent` | `ops_manager` | `auditor` |
| --- | --- | --- | --- |
| `GET /orders`, `/tickets`, `/audit-logs` | Yes | Yes | Yes |
| `POST /tickets/run` | Yes | Yes | `403` |
| Decide orders `<= ₹5,000` | Yes | Yes | `403` |
| Decide orders `> ₹5,000` / escalations | `403` | Yes | `403` |

## Dashboard Highlights

- **Dark Navy Sidebar + Warm Porcelain / Graphite Themes:** Clean `Warm Porcelain` light default (`#F4F7FA` canvas, `#0E1A26` sidebar & bottom 3D anchor bar) with `Graphite` dark toggle, **Comfortable / Compact** density, and **Focus Mode**.
- **Cards ↔ Split Inbox & `Ctrl/Cmd+K` Palette:** Switch between spacious approval cards and a 3-column Master-Detail Split Inbox; open the Command Palette with `Ctrl/Cmd+K`.
- **Decision Drawer:** Policy Check checklist, collapsible **Evidence Checked by AI** (`evidence_trace`), chronological **Timeline**, quick-pick reviewer note chips, dynamic **Before → After DB Preview**, and a two-step confirm guard on `> ₹5,000` approvals.
- **3D System Lab:** Procedural Three.js (`@react-three/fiber`) views for `Topology`, `Policy Cube`, and `Checkpoint Vault` with synchronized `3D` / `2D` schematic fallback.

## Tech Stack

| Layer | Technologies & Verified Versions |
| --- | --- |
| Frontend | Next.js `16.5.2`, React `19.3.1`, Tailwind CSS `4.3.3`, Motion `15.0.3`, Three.js `0.188.0`, `@react-three/fiber` `9.8.2`, `@react-three/drei` `10.7.9`, Lucide React `1.96.0`, `@fontsource-variable/dm-sans`, `@fontsource-variable/jetbrains-mono` |
| API & Orchestration | Python `3.11`, FastAPI `0.168.5`, Uvicorn `0.58.0`, LangGraph `1.3.6`, `langgraph-checkpoint-postgres` `3.3.0`, `psycopg` `3.3.11`, `pydantic-ai-slim` `2.84.0`, Pydantic `2.14.4` |
| MCP Server | `mcp` `2.4.1` (Streamable HTTP), `asyncpg` `0.32.0`, Pydantic `2.14.4` |
| Database & Runtime | PostgreSQL `18-alpine`, `node:26-alpine`, `python:3.11-slim` |
| Testing | `pytest` `9.2.0`, `pytest-asyncio` `1.5.0` (host `dev` dependency group only) |

## Project Structure

```text
opspilot/
├── .env.example
├── .gitignore
├── docker-compose.yml
├── api/
│   ├── Dockerfile
│   ├── graph.py
│   ├── main.py
│   ├── pyproject.toml
│   └── tests/
│       ├── conftest.py
│       ├── eval_triage.py
│       ├── test_api_rbac_and_concurrency.py
│       └── test_step3_hardening.py
├── backups/
│   └── .gitkeep
├── db/
│   └── seed.sql
├── docs/
│   ├── eval_results.md
│   └── screenshots/
│       └── README.md
├── mcp-server/
│   ├── Dockerfile
│   ├── pyproject.toml
│   └── server.py
└── web/
    ├── Dockerfile
    ├── next.config.ts
    ├── package.json
    ├── app/
    │   ├── api/backend/[...path]/route.ts
    │   ├── login/page.tsx
    │   ├── globals.css
    │   ├── layout.tsx
    │   └── page.tsx
    ├── components/
    └── lib/
```

## Quick Start (PowerShell)

```powershell
# 1. Create local .env from template and set GOOGLE_API_KEY + AUTH_SECRET
Copy-Item .env.example .env

# 2. Build and start all 4 services (PostgreSQL 18, MCP, FastAPI, Next.js)
docker compose up -d --build --wait
```

- **Dashboard:** `http://127.0.0.1:3000` (`/login`)
- **API Docs:** `http://127.0.0.1:8000/docs`
- **MCP Endpoint:** `http://127.0.0.1:8001/mcp`
- **Local Demo Accounts** (seeded only when `ENABLE_DEMO_ACCOUNTS=true`):
  - `aarav.agent@opspilot.local` (`support_agent`)
  - `priya.manager@opspilot.local` (`ops_manager`)
  - `kabir.audit@opspilot.local` (`auditor`)

## API Endpoints & MCP Tools

### FastAPI Endpoints (`api/main.py`)
- `GET /health` — Public dependency check (`postgres`, `mcp`)
- `GET /auth/config` — Public `{ demo_accounts_enabled }` flag
- `POST /auth/login` — Verifies credentials and sets `opspilot_session` cookie
- `POST /auth/logout` — Clears cookie (`Origin` CSRF checked)
- `GET /auth/me` — Returns authenticated user (`401` if unauthenticated)
- `POST /tickets/run` — Runs read-only AI triage (`support_agent` / `ops_manager`, `Idempotency-Key`, `Origin` CSRF)
- `GET /tickets` — Lists tickets (`?status=`, `?limit=`, `?offset=`, returns `X-Total-Count`, `X-Limit`, `X-Offset`, `X-Has-More`)
- `GET /tickets/{thread_id}` — Ticket detail with `evidence_trace`, `timeline`, and live LangGraph checkpoint state
- `POST /tickets/{thread_id}/decision` — Resumes `interrupt()` (`ops_manager` required above `₹5,000`, `409` on replay, `Origin` CSRF)
- `GET /orders` — Lists orders joined with customer tier and delivery age
- `GET /audit-logs` — Lists committed `audit_logs` (`?limit=`, `?offset=`, `X-Total-Count`, `X-Has-More`)

### MCP Tools & Resource (`mcp-server/server.py`)
- **Resource:** `policy://refund-rules`
- **Read-Only Tools (Exposed to AI):** `get_refund_policy`, `get_order`, `get_customer_history`
- **Transactional Write Tools (Backend Python Only):** `issue_refund`, `create_replacement_order`

## Testing & AI Evaluation

Run the backend test suite and sequential 12-case eval from `opspilot/api/`:

```powershell
uv run pytest -v
uv run python tests/eval_triage.py
```

- See [docs/eval_results.md](docs/eval_results.md) for the latest recorded eval run (`0 / 12` when `google:gemini-4-hydrogen` returned upstream `500` errors; read-only injection guardrail `PASS — all seeded orders remained delivered`).

## Docker Volumes, Persistence & Backup/Restore

`docker-compose.yml` mounts:
- `pgdata:/var/lib/postgresql` (PostgreSQL 18 named volume)
- `./db/seed.sql:/docker-entrypoint-initdb.d/seed.sql:ro` (read-only first-boot schema & seed)
- `./backups:/backups` (host-accessible backup directory)

```powershell
# Create a clean backup
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists -f /backups/opspilot_v1.sql'

# Restore into a database
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -f /backups/opspilot_v1.sql'
```

## Security Model & Public Deployment Checklist

OpsPilot is configured for local-first operation (`127.0.0.1` port bindings and `ENABLE_DEMO_ACCOUNTS=true`). Before any public deployment:
1. Set `ENABLE_DEMO_ACCOUNTS=false` and `NEXT_PUBLIC_DEMO_MODE=false`.
2. Set `AUTH_COOKIE_SECURE=true` behind an HTTPS reverse proxy.
3. Rotate `AUTH_SECRET` and `POSTGRES_PASSWORD` with strong random values.
4. Restrict `ALLOWED_ORIGINS` to your production domain(s) and replace the in-memory login rate limiter with Redis or reverse-proxy rate limiting.
