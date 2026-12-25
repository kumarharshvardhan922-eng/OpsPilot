# Deploying OpsPilot to Vercel Services (Beta) + Neon Postgres

OpsPilot is configured as a single-project **Vercel Services** deployment (`vercel.json`) with three services:

1. **`web`** (`web/`, Next.js 16.5.2) — Public entry point (`/(.*)` rewrite) with a runtime `/api/backend/*` proxy to `api`.
2. **`api`** (`api/`, FastAPI + LangGraph + Pydantic AI) — Private service bound to `mcp` via `MCP_SERVER_URL`.
3. **`mcp`** (`mcp-server/`, MCP SDK v2 Streamable HTTP) — Private stateless ASGI service (`server:app`) connected to Neon Postgres.

---

## 1. Provision Neon Postgres

1. Create a Neon project and database (e.g. `opspilot`).
2. Seed the initial schema and sample data (`db/seed.sql`) using the Neon SQL Editor or `psql`:
   ```bash
   psql "$DATABASE_URL_UNPOOLED" -f db/seed.sql
   ```
3. Copy both connection strings from Neon:
   - **Pooled (`-pooler`)** -> `DATABASE_URL`
   - **Direct / Unpooled** -> `DATABASE_URL_UNPOOLED`

> [!NOTE]
> Both `api` and `mcp` automatically disable prepared statements (`prepare_threshold=None` in `psycopg` and `statement_cache_size=0` in `asyncpg`) whenever `-pooler` is present in `DATABASE_URL` or `DB_DISABLE_PREPARED_STATEMENTS=true` is set. `api` uses `DATABASE_URL_UNPOOLED` during startup for DDL and `AsyncPostgresSaver.setup()`.

---

## 2. Configure Vercel Environment Variables

Set the following environment variables in your Vercel Project Settings (never commit secrets to Git):

### Required Secrets & Model Config
- `GOOGLE_API_KEY` — Gemini API key (needed by `api`)
- `GEMINI_MODEL` — e.g. `google:gemini-4-hydrogen`
- `DATABASE_URL` — Neon pooled connection string (`?sslmode=require`)
- `DATABASE_URL_UNPOOLED` — Neon direct connection string (`?sslmode=require`)
- `AUTH_SECRET` — Strong 32+ byte random hex string for HMAC-SHA256 session cookies

### Production Auth & CSRF Settings
- `AUTH_COOKIE_SECURE=true` (required for HTTPS on `*.vercel.app` / custom domain)
- `TRUST_VERCEL_DOMAIN=true` (automatically adds `VERCEL_URL`, `VERCEL_BRANCH_URL`, and `VERCEL_PROJECT_PRODUCTION_URL` to `ALLOWED_ORIGINS`)
- `ALLOWED_ORIGINS` — Optional comma-separated list of any additional custom HTTPS origins
- `ENABLE_DEMO_ACCOUNTS=false` (set `true` only for staging/demo previews, and set a strong `DEMO_SEED_PASSWORD` if enabled)
- `NEXT_PUBLIC_DEMO_MODE=false` (hides local demo quick-fill buttons on `/login` in production)

### MCP Service Transport Settings
- `MCP_ALLOWED_HOSTS=mcp:*,127.0.0.1:*,localhost:*,*.vercel.app`
- `MCP_VALIDATE_HOST=true`
- `MCP_VALIDATE_ORIGIN=false` (service-to-service HTTP calls from `api` do not send a browser `Origin` header)

> [!TIP]
> `INTERNAL_API_URL` (for `web`) and `MCP_SERVER_URL` (for `api`) are automatically injected at runtime by the `bindings` declared in `vercel.json`. `api/main.py` normalizes `MCP_SERVER_URL` with `/mcp` automatically.

---

## 3. Deploy

From `opspilot/` with the Vercel CLI:

```bash
vercel link
vercel deploy --prod
```

Vercel will install Python dependencies from `api/pyproject.toml` and `mcp-server/pyproject.toml` using Python `3.12` (`.python-version`) and keep `api/tests/` excluded from the serverless bundle via `excludeFiles`.
