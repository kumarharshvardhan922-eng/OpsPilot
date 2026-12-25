from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path
from typing import AsyncIterator

import httpx
import psycopg
import pytest
import pytest_asyncio
from dotenv import dotenv_values

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

OPSPILOT_ROOT = Path(__file__).resolve().parents[2]
ENV_PATH = OPSPILOT_ROOT / ".env"

_env_vals = dotenv_values(ENV_PATH) if ENV_PATH.exists() else {}

API_BASE_URL = os.getenv("API_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
WEB_PROXY_URL = os.getenv(
    "WEB_PROXY_URL", "http://127.0.0.1:3000/api/backend"
).rstrip("/")


def _resolve_database_url() -> str:
    if os.getenv("DATABASE_URL"):
        return os.environ["DATABASE_URL"]
    pg_user = os.getenv("POSTGRES_USER") or str(_env_vals.get("POSTGRES_USER") or "opspilot")
    pg_pass = os.getenv("POSTGRES_PASSWORD") or str(
        _env_vals.get("POSTGRES_PASSWORD") or "opspilot_local_dev"
    )
    pg_db = os.getenv("POSTGRES_DB") or str(_env_vals.get("POSTGRES_DB") or "opspilot")
    pg_port = os.getenv("POSTGRES_PORT") or str(_env_vals.get("POSTGRES_PORT") or "5432")
    return f"postgresql://{pg_user}:{pg_pass}@127.0.0.1:{pg_port}/{pg_db}"


DATABASE_URL = _resolve_database_url()
DEMO_PASSWORD = os.getenv("DEMO_SEED_PASSWORD") or str(
    _env_vals.get("DEMO_SEED_PASSWORD") or "OpsPilot@2026"
)


class CleanupTracker:
    """Records test thread_ids and order_ids and restores clean DB baseline on teardown."""

    def __init__(self) -> None:
        self.thread_ids: set[str] = set()
        self.order_ids: set[int] = {4821, 4822, 4823, 4824}
        self.idempotency_keys: set[str] = set()

    def track_thread(self, thread_id: str | None) -> None:
        if thread_id:
            self.thread_ids.add(thread_id)

    def track_order(self, order_id: int | None) -> None:
        if order_id:
            self.order_ids.add(order_id)

    def track_key(self, key: str | None) -> None:
        if key:
            self.idempotency_keys.add(key)

    def cleanup(self) -> None:
        tids = list(self.thread_ids)
        oids = list(self.order_ids)
        ikeys = list(self.idempotency_keys)
        with psycopg.connect(DATABASE_URL, autocommit=True) as conn:
            conn.execute(
                "UPDATE orders SET status = 'delivered' WHERE id = ANY(%s)",
                ([4821, 4822, 4823, 4824],),
            )
            if oids:
                conn.execute(
                    "DELETE FROM audit_logs WHERE order_id = ANY(%s)",
                    (oids,),
                )
            if ikeys:
                conn.execute(
                    "DELETE FROM idempotency_requests WHERE key = ANY(%s)",
                    (ikeys,),
                )
            if tids:
                conn.execute(
                    "DELETE FROM ops_tickets WHERE thread_id = ANY(%s)",
                    (tids,),
                )
                for tbl in ("checkpoint_writes", "checkpoint_blobs", "checkpoints"):
                    conn.execute(
                        f"DELETE FROM {tbl} WHERE thread_id = ANY(%s)",
                        (tids,),
                    )


@pytest.fixture()
def tracker() -> CleanupTracker:
    tr = CleanupTracker()
    try:
        yield tr
    finally:
        tr.cleanup()


async def _login_client(email: str) -> httpx.AsyncClient:
    client = httpx.AsyncClient(base_url=API_BASE_URL, timeout=120.0)
    resp = await client.post(
        "/auth/login",
        json={"email": email, "password": DEMO_PASSWORD},
    )
    if resp.status_code != 200:
        await client.aclose()
        raise RuntimeError(f"Login failed for {email}: {resp.status_code}")
    return client


@pytest_asyncio.fixture()
async def anon_client() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient(base_url=API_BASE_URL, timeout=30.0) as client:
        yield client


@pytest_asyncio.fixture()
async def agent_client() -> AsyncIterator[httpx.AsyncClient]:
    client = await _login_client("aarav.agent@opspilot.local")
    try:
        yield client
    finally:
        await client.aclose()


@pytest_asyncio.fixture()
async def manager_client() -> AsyncIterator[httpx.AsyncClient]:
    client = await _login_client("priya.manager@opspilot.local")
    try:
        yield client
    finally:
        await client.aclose()


@pytest_asyncio.fixture()
async def auditor_client() -> AsyncIterator[httpx.AsyncClient]:
    client = await _login_client("kabir.audit@opspilot.local")
    try:
        yield client
    finally:
        await client.aclose()
