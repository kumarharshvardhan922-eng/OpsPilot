from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import sys
import time
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any, Literal
from urllib.parse import urlparse
from uuid import uuid4

# pyrefly: ignore[missing-import]
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
# pyrefly: ignore[missing-import]
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
# pyrefly: ignore[missing-import]
from langgraph.types import Command
# pyrefly: ignore[missing-import]
from psycopg.rows import dict_row
# pyrefly: ignore[missing-import]
from psycopg_pool import AsyncConnectionPool
from pydantic import BaseModel, Field, ValidationError

from graph import build_graph

load_dotenv()

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

logger = logging.getLogger("opspilot.api")

def normalize_mcp_url(raw_url: str) -> str:
    """Ensure MCP_SERVER_URL ends with /mcp (Vercel service bindings omit path)."""
    cleaned = raw_url.strip().rstrip("/")
    if not cleaned:
        return "http://127.0.0.1:8001/mcp"
    if cleaned.endswith("/mcp"):
        return cleaned
    return f"{cleaned}/mcp"


DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://opspilot:opspilot_local_dev@127.0.0.1:5432/opspilot",
)
DATABASE_URL_UNPOOLED = os.getenv("DATABASE_URL_UNPOOLED", "").strip() or DATABASE_URL
DB_DISABLE_PREPARED_STATEMENTS = (
    os.getenv("DB_DISABLE_PREPARED_STATEMENTS", "false").lower() == "true"
    or "-pooler" in DATABASE_URL
)
DB_POOL_MIN_SIZE = int(os.getenv("DB_POOL_MIN_SIZE", "1"))
DB_POOL_MAX_SIZE = int(os.getenv("DB_POOL_MAX_SIZE", "5"))
MCP_SERVER_URL = normalize_mcp_url(
    os.getenv("MCP_SERVER_URL", "http://127.0.0.1:8001/mcp")
)
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "google:gemini-4-hydrogen")

SESSION_COOKIE_NAME = "opspilot_session"
SESSION_TTL_SECONDS = 12 * 60 * 60
AUTH_COOKIE_SECURE = os.getenv("AUTH_COOKIE_SECURE", "false").lower() == "true"
ENABLE_DEMO_ACCOUNTS = os.getenv("ENABLE_DEMO_ACCOUNTS", "true").lower() == "true"

_is_vercel_prod = os.getenv("VERCEL_ENV", "").strip().lower() == "production"
_disable_docs_env = os.getenv("DISABLE_API_DOCS", "").strip().lower()
DISABLE_API_DOCS = (
    _disable_docs_env == "true"
    or (_is_vercel_prod and _disable_docs_env != "false")
)

_raw_auth_secret = os.getenv("AUTH_SECRET", "").strip()
if not _raw_auth_secret:
    if _is_vercel_prod or os.getenv("REQUIRE_AUTH_SECRET", "false").lower() == "true":
        raise RuntimeError("AUTH_SECRET must be set in production.")
    logger.warning("AUTH_SECRET is not set; generating ephemeral runtime secret.")
    _raw_auth_secret = secrets.token_hex(32)
AUTH_SECRET_BYTES = _raw_auth_secret.encode("utf-8")

# In-memory sliding window per client IP (multi-instance deploys should use Redis/proxy limiting)
_LOGIN_FAILURES: dict[str, list[float]] = defaultdict(list)
_LOGIN_MAX_FAILURES = 10
_LOGIN_WINDOW_SECONDS = 60.0

ALLOWED_TICKET_STATUSES = {
    "pending_approval",
    "approved",
    "rejected",
    "denied",
    "needs_info",
    "failed",
}

ALL_ROLES = {"support_agent", "ops_manager", "auditor"}
OPERATOR_ROLES = {"support_agent", "ops_manager"}
IDEMPOTENCY_KEY_RE = re.compile(r"^[A-Za-z0-9._:-]{8,128}$")


def _normalize_origin(raw: str) -> str:
    parsed = urlparse(raw.strip().rstrip("/"))
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
    return raw.strip().rstrip("/").lower()


_default_origins = (
    "http://127.0.0.1:3000,http://localhost:3000,"
    "http://127.0.0.1:8000,http://localhost:8000"
)
ALLOWED_ORIGINS = {
    _normalize_origin(o)
    for o in os.getenv("ALLOWED_ORIGINS", _default_origins).split(",")
    if o.strip()
}
if os.getenv("TRUST_VERCEL_DOMAIN", "false").lower() == "true":
    for _vercel_host_var in (
        "VERCEL_URL",
        "VERCEL_BRANCH_URL",
        "VERCEL_PROJECT_PRODUCTION_URL",
    ):
        _host = os.getenv(_vercel_host_var, "").strip()
        if _host:
            ALLOWED_ORIGINS.add(_normalize_origin(f"https://{_host}"))

CREATE_OPS_TICKETS_SQL = """
CREATE TABLE IF NOT EXISTS ops_tickets (
    thread_id TEXT PRIMARY KEY,
    order_id INTEGER,
    user_message TEXT NOT NULL,
    triage_action TEXT,
    amount_inr INTEGER,
    summary TEXT,
    status TEXT NOT NULL CHECK (
        status IN (
            'pending_approval',
            'approved',
            'rejected',
            'denied',
            'needs_info',
            'failed'
        )
    ),
    interrupt_payload JSONB,
    reviewer_note TEXT,
    execution_result TEXT,
    created_by_email TEXT,
    reviewed_by_email TEXT,
    reviewed_by_role TEXT,
    evidence_trace JSONB NOT NULL DEFAULT '[]'::jsonb,
    timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
    idempotency_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
"""

ALTER_OPS_TICKETS_SQL = """
ALTER TABLE ops_tickets
    ADD COLUMN IF NOT EXISTS created_by_email TEXT,
    ADD COLUMN IF NOT EXISTS reviewed_by_email TEXT,
    ADD COLUMN IF NOT EXISTS reviewed_by_role TEXT,
    ADD COLUMN IF NOT EXISTS evidence_trace JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
"""

CREATE_OPS_TICKETS_IDEMPOTENCY_INDEX_SQL = """
CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_tickets_idempotency_key
    ON ops_tickets (idempotency_key)
    WHERE idempotency_key IS NOT NULL;
"""

CREATE_IDEMPOTENCY_REQUESTS_SQL = """
CREATE TABLE IF NOT EXISTS idempotency_requests (
    key TEXT PRIMARY KEY,
    user_email TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed')),
    thread_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
"""

CREATE_OPS_TICKETS_INDEX_SQL = """
CREATE INDEX IF NOT EXISTS idx_ops_tickets_status
    ON ops_tickets (status, updated_at DESC);
"""

CREATE_APP_USERS_SQL = """
CREATE TABLE IF NOT EXISTS app_users (
    id SERIAL PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('support_agent', 'ops_manager', 'auditor')),
    password_hash TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
"""

DEMO_ACCOUNTS = [
    ("aarav.agent@opspilot.local", "Aarav Mehta", "support_agent"),
    ("priya.manager@opspilot.local", "Priya Nair", "ops_manager"),
    ("kabir.audit@opspilot.local", "Kabir Rao", "auditor"),
]


def _hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1)
    return f"scrypt${salt.hex()}${dk.hex()}"


def _verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_hex, dk_hex = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(dk_hex)
    except ValueError:
        return False
    candidate = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1)
    return hmac.compare_digest(candidate, expected)


def _sign_session(user: dict[str, Any]) -> str:
    payload = {
        "sub": user["id"],
        "email": user["email"],
        "full_name": user["full_name"],
        "role": user["role"],
        "exp": int(time.time()) + SESSION_TTL_SECONDS,
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(AUTH_SECRET_BYTES, b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def _verify_session(token: str) -> dict[str, Any] | None:
    try:
        b64, sig = token.rsplit(".", 1)
    except ValueError:
        return None
    expected_sig = hmac.new(
        AUTH_SECRET_BYTES, b64.encode("ascii"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return None
    try:
        padded = b64 + "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
    except Exception:
        return None
    if int(payload.get("exp", 0)) < int(time.time()):
        return None
    if payload.get("role") not in ALL_ROLES:
        return None
    return {
        "id": payload["sub"],
        "email": payload["email"],
        "full_name": payload["full_name"],
        "role": payload["role"],
    }


def _check_login_rate_limit(client_ip: str) -> None:
    now = time.monotonic()
    recent = [t for t in _LOGIN_FAILURES[client_ip] if now - t < _LOGIN_WINDOW_SECONDS]
    _LOGIN_FAILURES[client_ip] = recent
    if len(recent) >= _LOGIN_MAX_FAILURES:
        raise HTTPException(
            status_code=429,
            detail="Too many failed login attempts. Please wait a minute and try again.",
        )


def _record_login_failure(client_ip: str) -> None:
    _LOGIN_FAILURES[client_ip].append(time.monotonic())


def _clear_login_failures(client_ip: str) -> None:
    _LOGIN_FAILURES.pop(client_ip, None)


def get_current_user(request: Request) -> dict[str, Any]:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required.")
    user = _verify_session(token)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid or expired session.")
    return user


def require_operator(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user["role"] not in OPERATOR_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Support agent or Ops manager role required for this action.",
        )
    return user


def verify_csrf_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    if origin:
        if _normalize_origin(origin) not in ALLOWED_ORIGINS:
            raise HTTPException(status_code=403, detail="Cross-origin request rejected.")
        return
    referer = request.headers.get("referer")
    if referer:
        if _normalize_origin(referer) not in ALLOWED_ORIGINS:
            raise HTTPException(status_code=403, detail="Cross-origin request rejected.")


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class UserPublic(BaseModel):
    id: int
    email: str
    full_name: str
    role: Literal["support_agent", "ops_manager", "auditor"]


class RunTicketRequest(BaseModel):
    user_message: str = Field(min_length=3, max_length=2000)
    thread_id: str | None = Field(default=None, min_length=3, max_length=100)
    idempotency_key: str | None = Field(default=None)


class DecisionRequest(BaseModel):
    approved: bool
    reviewer_note: str = Field(
        min_length=1,
        max_length=500,
        description="Required reason for approving or rejecting",
    )
    action: Literal["issue_refund", "create_replacement_order"] | None = None


class TicketResponse(BaseModel):
    thread_id: str
    status: str
    order_id: int | None = None
    triage_action: str | None = None
    amount_inr: int | None = None
    summary: str | None = None
    interrupt: dict[str, Any] | None = None
    reviewer_note: str | None = None
    execution_result: str | None = None
    created_by_email: str | None = None
    reviewed_by_email: str | None = None
    reviewed_by_role: str | None = None
    evidence_count: int = 0
    evidence_trace: list[dict[str, Any]] | None = None
    timeline: list[dict[str, Any]] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class TicketDetailResponse(TicketResponse):
    user_message: str
    checkpoint_next: list[str] = Field(default_factory=list)
    pending_interrupts: list[dict[str, Any]] = Field(default_factory=list)


async def _init_schema_and_checkpointer(pool: AsyncConnectionPool) -> AsyncPostgresSaver:
    async with pool.connection() as conn:
        await conn.execute(CREATE_OPS_TICKETS_SQL)
        await conn.execute(ALTER_OPS_TICKETS_SQL)
        await conn.execute(CREATE_OPS_TICKETS_INDEX_SQL)
        await conn.execute(CREATE_OPS_TICKETS_IDEMPOTENCY_INDEX_SQL)
        await conn.execute(CREATE_IDEMPOTENCY_REQUESTS_SQL)
        await conn.execute(CREATE_APP_USERS_SQL)

        if ENABLE_DEMO_ACCOUNTS:
            demo_password = os.getenv("DEMO_SEED_PASSWORD", "OpsPilot@2026")
            for email, full_name, role in DEMO_ACCOUNTS:
                pw_hash = _hash_password(demo_password)
                await conn.execute(
                    """
                    INSERT INTO app_users (email, full_name, role, password_hash)
                    VALUES (%s, %s, %s, %s)
                    ON CONFLICT (email) DO NOTHING
                    """,
                    (email, full_name, role, pw_hash),
                )

    checkpointer = AsyncPostgresSaver(pool)
    await checkpointer.setup()
    return checkpointer


@asynccontextmanager
async def lifespan(app: FastAPI):
    prepare_threshold = None if DB_DISABLE_PREPARED_STATEMENTS else 0
    pool = AsyncConnectionPool(
        conninfo=DATABASE_URL,
        min_size=DB_POOL_MIN_SIZE,
        max_size=DB_POOL_MAX_SIZE,
        open=False,
        kwargs={
            "autocommit": True,
            "row_factory": dict_row,
            "prepare_threshold": prepare_threshold,
        },
    )
    await pool.open()
    try:
        if DATABASE_URL_UNPOOLED != DATABASE_URL:
            setup_pool = AsyncConnectionPool(
                conninfo=DATABASE_URL_UNPOOLED,
                min_size=1,
                max_size=2,
                open=False,
                kwargs={
                    "autocommit": True,
                    "row_factory": dict_row,
                    "prepare_threshold": 0,
                },
            )
            await setup_pool.open()
            try:
                await _init_schema_and_checkpointer(setup_pool)
            finally:
                await setup_pool.close()
            checkpointer = AsyncPostgresSaver(pool)
        else:
            checkpointer = await _init_schema_and_checkpointer(pool)

        graph = build_graph(
            checkpointer=checkpointer,
            mcp_url=MCP_SERVER_URL,
            model_name=GEMINI_MODEL,
        )

        app.state.pool = pool
        app.state.checkpointer = checkpointer
        app.state.graph = graph
        yield
    finally:
        await pool.close()


app = FastAPI(
    title="OpsPilot API",
    version="0.1.0",
    lifespan=lifespan,
    docs_url=None if DISABLE_API_DOCS else "/docs",
    redoc_url=None if DISABLE_API_DOCS else "/redoc",
    openapi_url=None if DISABLE_API_DOCS else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:3000", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[
        "X-Total-Count",
        "X-Limit",
        "X-Offset",
        "X-Has-More",
        "X-Idempotent-Replay",
    ],
)


async def _check_mcp_reachable() -> bool:
    parsed = urlparse(MCP_SERVER_URL)
    host = parsed.hostname or "127.0.0.1"
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        _, writer = await asyncio.wait_for(
            asyncio.open_connection(host, port), timeout=2.0
        )
        writer.close()
        await writer.wait_closed()
        return True
    except Exception:
        return False


def _row_to_ticket_response(
    row: dict[str, Any], *, include_evidence: bool = True
) -> TicketResponse:
    evidence = row.get("evidence_trace") or []
    return TicketResponse(
        thread_id=row["thread_id"],
        status=row["status"],
        order_id=row.get("order_id"),
        triage_action=row.get("triage_action"),
        amount_inr=row.get("amount_inr"),
        summary=row.get("summary"),
        interrupt=row.get("interrupt_payload"),
        reviewer_note=row.get("reviewer_note"),
        execution_result=row.get("execution_result"),
        created_by_email=row.get("created_by_email"),
        reviewed_by_email=row.get("reviewed_by_email"),
        reviewed_by_role=row.get("reviewed_by_role"),
        evidence_count=len(evidence),
        evidence_trace=evidence if include_evidence else None,
        timeline=row.get("timeline") or [],
        created_at=row.get("created_at"),
        updated_at=row.get("updated_at"),
    )


@app.get("/health")
async def health() -> dict[str, Any]:
    pg_ok = False
    try:
        async with app.state.pool.connection() as conn:
            await conn.execute("SELECT 1")
        pg_ok = True
    except Exception:
        pg_ok = False

    mcp_ok = await _check_mcp_reachable()
    if not (pg_ok and mcp_ok):
        raise HTTPException(
            status_code=503,
            detail={
                "status": "degraded",
                "postgres": "ok" if pg_ok else "unreachable",
                "mcp": "ok" if mcp_ok else "unreachable",
            },
        )
    return {"status": "ok", "postgres": "ok", "mcp": "ok"}


@app.get("/auth/config")
async def auth_config() -> dict[str, bool]:
    return {"demo_accounts_enabled": ENABLE_DEMO_ACCOUNTS}


@app.post("/auth/login")
async def login(
    body: LoginRequest, request: Request, response: Response
) -> dict[str, Any]:
    client_ip = request.client.host if request.client else "unknown"
    _check_login_rate_limit(client_ip)

    email = body.email.strip().lower()
    async with app.state.pool.connection() as conn:
        user_row = await (
            await conn.execute(
                """
                SELECT id, email, full_name, role, password_hash, is_active
                FROM app_users
                WHERE LOWER(email) = %s
                """,
                (email,),
            )
        ).fetchone()

    if (
        user_row is None
        or not user_row["is_active"]
        or not _verify_password(body.password, user_row["password_hash"])
    ):
        _record_login_failure(client_ip)
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    _clear_login_failures(client_ip)
    user_public = {
        "id": user_row["id"],
        "email": user_row["email"],
        "full_name": user_row["full_name"],
        "role": user_row["role"],
    }
    token = _sign_session(user_public)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=AUTH_COOKIE_SECURE,
        max_age=SESSION_TTL_SECONDS,
        path="/",
    )
    return {"user": user_public}


@app.post("/auth/logout")
async def logout(
    response: Response,
    _csrf: None = Depends(verify_csrf_origin),
) -> dict[str, bool]:
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        samesite="lax",
        secure=AUTH_COOKIE_SECURE,
    )
    return {"ok": True}


@app.get("/auth/me")
async def auth_me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"user": user}


@app.post("/tickets/run", response_model=TicketResponse)
async def run_ticket(
    body: RunTicketRequest,
    request: Request,
    response: Response,
    _csrf: None = Depends(verify_csrf_origin),
    user: dict[str, Any] = Depends(require_operator),
) -> TicketResponse:
    header_key = request.headers.get("idempotency-key")
    if header_key and body.idempotency_key and header_key != body.idempotency_key:
        raise HTTPException(
            status_code=400,
            detail="Idempotency-Key header and body idempotency_key do not match.",
        )
    idem_key = body.idempotency_key or header_key
    if idem_key is not None:
        if not IDEMPOTENCY_KEY_RE.match(idem_key):
            raise HTTPException(
                status_code=422,
                detail="Invalid idempotency_key: must be 8-128 chars of [A-Za-z0-9._:-].",
            )
        async with app.state.pool.connection() as conn:
            claimed = await (
                await conn.execute(
                    """
                    INSERT INTO idempotency_requests (key, user_email, status)
                    VALUES (%s, %s, 'in_progress')
                    ON CONFLICT (key) DO NOTHING
                    RETURNING key
                    """,
                    (idem_key, user["email"]),
                )
            ).fetchone()
            if claimed is None:
                existing = await (
                    await conn.execute(
                        "SELECT * FROM idempotency_requests WHERE key = %s",
                        (idem_key,),
                    )
                ).fetchone()
                if existing and existing["user_email"] != user["email"]:
                    raise HTTPException(
                        status_code=409,
                        detail="Idempotency key belongs to another user.",
                    )
                if existing and existing["status"] == "in_progress":
                    raise HTTPException(
                        status_code=409,
                        detail="A ticket submission with this idempotency key is already in progress.",
                    )
                if existing and existing["status"] == "completed" and existing.get("thread_id"):
                    ticket_row = await (
                        await conn.execute(
                            "SELECT * FROM ops_tickets WHERE thread_id = %s",
                            (existing["thread_id"],),
                        )
                    ).fetchone()
                    if ticket_row:
                        response.headers["X-Idempotent-Replay"] = "true"
                        return _row_to_ticket_response(ticket_row, include_evidence=True)

    thread_id = body.thread_id or f"ticket-{uuid4().hex[:10]}"
    config = {"configurable": {"thread_id": thread_id}}
    submitted_at = datetime.now(timezone.utc).isoformat()

    try:
        output = await app.state.graph.ainvoke(
            {"thread_id": thread_id, "user_message": body.user_message},
            config=config,
            version="v2",
        )
    except Exception:
        if idem_key is not None:
            async with app.state.pool.connection() as conn:
                await conn.execute(
                    "DELETE FROM idempotency_requests WHERE key = %s AND status = 'in_progress'",
                    (idem_key,),
                )
        raise

    state_values = output.value or {}
    interrupts = output.interrupts or ()
    interrupt_payload = interrupts[0].value if interrupts else None
    status = (
        "pending_approval"
        if interrupt_payload
        else state_values.get("final_status", "failed")
    )
    evidence_trace = state_values.get("evidence_trace") or []
    tools_used = [e.get("tool", "unknown") for e in evidence_trace]
    triage_action = state_values.get("triage_action") or "unknown"
    completed_at = datetime.now(timezone.utc).isoformat()

    outcome_event = (
        "paused_for_approval"
        if status == "pending_approval"
        else "auto_denied"
        if status == "denied"
        else "needs_info"
        if status == "needs_info"
        else "failed"
    )
    outcome_detail = (
        "Paused at LangGraph human_approval checkpoint in PostgreSQL."
        if status == "pending_approval"
        else state_values.get("execution_result") or state_values.get("summary") or status
    )

    timeline = [
        {
            "event": "submitted",
            "actor": f"{user['email']} ({user['role']})",
            "detail": "Ticket submitted for AI triage.",
            "at": submitted_at,
        },
        {
            "event": "triage_completed",
            "actor": "ai_triage",
            "detail": (
                f"Checked {len(evidence_trace)} read-only MCP tool(s) "
                f"({', '.join(tools_used) if tools_used else 'none'}); "
                f"recommended {triage_action}."
            ),
            "at": completed_at,
        },
        {
            "event": outcome_event,
            "actor": "langgraph",
            "detail": outcome_detail,
            "at": completed_at,
        },
    ]

    try:
        async with app.state.pool.connection() as conn:
            row = await (
                await conn.execute(
                    """
                    INSERT INTO ops_tickets (
                        thread_id, order_id, user_message, triage_action,
                        amount_inr, summary, status, interrupt_payload,
                        execution_result, created_by_email, evidence_trace,
                        timeline, idempotency_key
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s::jsonb, %s::jsonb, %s)
                    ON CONFLICT (thread_id) DO UPDATE SET
                        order_id = EXCLUDED.order_id,
                        user_message = EXCLUDED.user_message,
                        triage_action = EXCLUDED.triage_action,
                        amount_inr = EXCLUDED.amount_inr,
                        summary = EXCLUDED.summary,
                        status = EXCLUDED.status,
                        interrupt_payload = EXCLUDED.interrupt_payload,
                        execution_result = EXCLUDED.execution_result,
                        created_by_email = COALESCE(ops_tickets.created_by_email, EXCLUDED.created_by_email),
                        evidence_trace = EXCLUDED.evidence_trace,
                        timeline = EXCLUDED.timeline,
                        idempotency_key = COALESCE(ops_tickets.idempotency_key, EXCLUDED.idempotency_key),
                        updated_at = NOW()
                    RETURNING *
                    """,
                    (
                        thread_id,
                        state_values.get("order_id"),
                        body.user_message,
                        state_values.get("triage_action"),
                        state_values.get("amount_inr"),
                        state_values.get("summary"),
                        status,
                        json.dumps(interrupt_payload) if interrupt_payload is not None else None,
                        None if interrupt_payload else state_values.get("execution_result"),
                        user["email"],
                        json.dumps(evidence_trace),
                        json.dumps(timeline),
                        idem_key,
                    ),
                )
            ).fetchone()
            if idem_key is not None:
                await conn.execute(
                    """
                    UPDATE idempotency_requests
                    SET status = 'completed', thread_id = %s, updated_at = NOW()
                    WHERE key = %s
                    """,
                    (thread_id, idem_key),
                )
    except Exception:
        if idem_key is not None:
            async with app.state.pool.connection() as conn:
                await conn.execute(
                    "DELETE FROM idempotency_requests WHERE key = %s AND status = 'in_progress'",
                    (idem_key,),
                )
        raise

    return _row_to_ticket_response(row, include_evidence=True)


@app.get("/tickets", response_model=list[TicketResponse])
async def list_tickets(
    response: Response,
    status: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _user: dict[str, Any] = Depends(get_current_user),
) -> list[TicketResponse]:
    if status is not None and status not in ALLOWED_TICKET_STATUSES:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid status '{status}'. Allowed: {sorted(ALLOWED_TICKET_STATUSES)}",
        )

    async with app.state.pool.connection() as conn:
        if status is not None:
            total = (
                await (
                    await conn.execute(
                        "SELECT COUNT(*) AS cnt FROM ops_tickets WHERE status = %s",
                        (status,),
                    )
                ).fetchone()
            )["cnt"]
            rows = await (
                await conn.execute(
                    "SELECT * FROM ops_tickets WHERE status = %s ORDER BY updated_at DESC LIMIT %s OFFSET %s",
                    (status, limit, offset),
                )
            ).fetchall()
        else:
            total = (
                await (
                    await conn.execute("SELECT COUNT(*) AS cnt FROM ops_tickets")
                ).fetchone()
            )["cnt"]
            rows = await (
                await conn.execute(
                    "SELECT * FROM ops_tickets ORDER BY updated_at DESC LIMIT %s OFFSET %s",
                    (limit, offset),
                )
            ).fetchall()

    response.headers["X-Total-Count"] = str(total)
    response.headers["X-Limit"] = str(limit)
    response.headers["X-Offset"] = str(offset)
    response.headers["X-Has-More"] = "true" if (offset + len(rows) < total) else "false"
    return [_row_to_ticket_response(row, include_evidence=False) for row in rows]


@app.get("/tickets/{thread_id}", response_model=TicketDetailResponse)
async def get_ticket(
    thread_id: str,
    _user: dict[str, Any] = Depends(get_current_user),
) -> TicketDetailResponse:
    async with app.state.pool.connection() as conn:
        row = await (
            await conn.execute(
                "SELECT * FROM ops_tickets WHERE thread_id = %s",
                (thread_id,),
            )
        ).fetchone()

    if row is None:
        raise HTTPException(status_code=404, detail=f"Ticket '{thread_id}' not found.")

    config = {"configurable": {"thread_id": thread_id}}
    snapshot = await app.state.graph.aget_state(config)
    pending_interrupts = [
        {"id": intr.id, "value": intr.value} for intr in (snapshot.interrupts or ())
    ]

    evidence = row.get("evidence_trace") or []
    return TicketDetailResponse(
        thread_id=row["thread_id"],
        user_message=row["user_message"],
        status=row["status"],
        order_id=row.get("order_id"),
        triage_action=row.get("triage_action"),
        amount_inr=row.get("amount_inr"),
        summary=row.get("summary"),
        interrupt=row.get("interrupt_payload"),
        reviewer_note=row.get("reviewer_note"),
        execution_result=row.get("execution_result"),
        created_by_email=row.get("created_by_email"),
        reviewed_by_email=row.get("reviewed_by_email"),
        reviewed_by_role=row.get("reviewed_by_role"),
        evidence_count=len(evidence),
        evidence_trace=evidence,
        timeline=row.get("timeline") or [],
        created_at=row.get("created_at"),
        updated_at=row.get("updated_at"),
        checkpoint_next=list(snapshot.next or ()),
        pending_interrupts=pending_interrupts,
    )


@app.post("/tickets/{thread_id}/decision", response_model=TicketResponse)
async def decide_ticket(
    thread_id: str,
    body: DecisionRequest,
    _csrf: None = Depends(verify_csrf_origin),
    user: dict[str, Any] = Depends(require_operator),
) -> TicketResponse:
    async with app.state.pool.connection() as conn:
        row = await (
            await conn.execute(
                "SELECT * FROM ops_tickets WHERE thread_id = %s",
                (thread_id,),
            )
        ).fetchone()

    if row is None:
        raise HTTPException(status_code=404, detail=f"Ticket '{thread_id}' not found.")

    if row["status"] != "pending_approval":
        raise HTTPException(
            status_code=409,
            detail=f"Ticket '{thread_id}' is already '{row['status']}' and cannot be decided again.",
        )

    amount_inr = row.get("amount_inr")
    triage_action = row.get("triage_action")
    requires_manager = (
        amount_inr is None
        or amount_inr > 5000
        or triage_action == "escalate_to_manager"
    )
    if requires_manager and user["role"] != "ops_manager":
        raise HTTPException(
            status_code=403,
            detail="Manager role required to approve or reject orders above ₹5,000.",
        )

    config = {"configurable": {"thread_id": thread_id}}
    snapshot = await app.state.graph.aget_state(config)
    if not snapshot.interrupts:
        raise HTTPException(
            status_code=409,
            detail=f"Ticket '{thread_id}' has no pending LangGraph interrupt.",
        )

    attribution = f" (reviewed by {user['email']} [{user['role']}])"
    max_note_len = 500 - len(attribution)
    attributed_note = f"{body.reviewer_note[:max_note_len]}{attribution}"
    resume_payload = body.model_dump(exclude_none=True)
    resume_payload["reviewer_note"] = attributed_note

    try:
        output = await app.state.graph.ainvoke(
            Command(resume=resume_payload),
            config=config,
            version="v2",
        )
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=exc.errors()) from exc

    state_values = output.value or {}
    final_status = state_values.get("final_status", "failed")
    execution_result = state_values.get("execution_result")
    decided_at = datetime.now(timezone.utc).isoformat()

    existing_timeline = list(row.get("timeline") or [])
    existing_timeline.append(
        {
            "event": "approved" if body.approved else "rejected",
            "actor": f"{user['email']} ({user['role']})",
            "detail": body.reviewer_note,
            "at": decided_at,
        }
    )
    if final_status == "approved":
        existing_timeline.append(
            {
                "event": "db_updated",
                "actor": "mcp_server",
                "detail": execution_result or "Committed order update in PostgreSQL.",
                "at": datetime.now(timezone.utc).isoformat(),
            }
        )
    elif final_status == "failed":
        existing_timeline.append(
            {
                "event": "failed",
                "actor": "mcp_server",
                "detail": execution_result or "MCP write failed.",
                "at": datetime.now(timezone.utc).isoformat(),
            }
        )

    async with app.state.pool.connection() as conn:
        updated = await (
            await conn.execute(
                """
                UPDATE ops_tickets
                SET status = %s,
                    reviewer_note = %s,
                    execution_result = %s,
                    reviewed_by_email = %s,
                    reviewed_by_role = %s,
                    timeline = %s::jsonb,
                    interrupt_payload = NULL,
                    updated_at = NOW()
                WHERE thread_id = %s AND status = 'pending_approval'
                RETURNING *
                """,
                (
                    final_status,
                    body.reviewer_note,
                    execution_result,
                    user["email"],
                    user["role"],
                    json.dumps(existing_timeline),
                    thread_id,
                ),
            )
        ).fetchone()

    if updated is None:
        raise HTTPException(
            status_code=409,
            detail=f"Ticket '{thread_id}' was already resolved concurrently.",
        )

    return _row_to_ticket_response(updated, include_evidence=True)


@app.get("/orders")
async def list_orders(
    _user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    async with app.state.pool.connection() as conn:
        rows = await (
            await conn.execute(
                """
                SELECT
                    o.id,
                    o.customer_id,
                    o.item_name,
                    o.amount_inr,
                    o.status,
                    o.delivered_at,
                    EXTRACT(DAY FROM (NOW() - o.delivered_at))::int AS days_since_delivery,
                    c.name AS customer_name,
                    c.email,
                    c.tier
                FROM orders o
                JOIN customers c ON c.id = o.customer_id
                ORDER BY o.id ASC
                """
            )
        ).fetchall()
    return list(rows)


@app.get("/audit-logs")
async def list_audit_logs(
    response: Response,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    async with app.state.pool.connection() as conn:
        total = (
            await (
                await conn.execute("SELECT COUNT(*) AS cnt FROM audit_logs")
            ).fetchone()
        )["cnt"]
        rows = await (
            await conn.execute(
                """
                SELECT id, order_id, actor, action, details, created_at
                FROM audit_logs
                ORDER BY created_at DESC, id DESC
                LIMIT %s OFFSET %s
                """,
                (limit, offset),
            )
        ).fetchall()

    response.headers["X-Total-Count"] = str(total)
    response.headers["X-Limit"] = str(limit)
    response.headers["X-Offset"] = str(offset)
    response.headers["X-Has-More"] = "true" if (offset + len(rows) < total) else "false"
    return list(rows)
