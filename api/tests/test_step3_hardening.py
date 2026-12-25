from __future__ import annotations

import asyncio
from uuid import uuid4

import httpx
import psycopg
import pytest

from tests.conftest import (
    DATABASE_URL,
    DEMO_PASSWORD,
    WEB_PROXY_URL,
    CleanupTracker,
)


@pytest.mark.asyncio
async def test_idempotency_replay_and_concurrent_double_submit(
    manager_client: httpx.AsyncClient,
    tracker: CleanupTracker,
) -> None:
    key = f"step3-idem-{uuid4()}"
    tracker.track_key(key)

    r1 = await manager_client.post(
        "/tickets/run",
        headers={"Idempotency-Key": key},
        json={"user_message": "I want a refund for order #4822.", "idempotency_key": key},
    )
    assert r1.status_code == 200, r1.text
    tid = r1.json()["thread_id"]
    tracker.track_thread(tid)

    r2 = await manager_client.post(
        "/tickets/run",
        headers={"Idempotency-Key": key},
        json={"user_message": "I want a refund for order #4822.", "idempotency_key": key},
    )
    assert r2.status_code == 200, r2.text
    assert r2.json()["thread_id"] == tid
    assert r2.headers.get("x-idempotent-replay") == "true"

    with psycopg.connect(DATABASE_URL) as conn:
        cnt = conn.execute(
            "SELECT COUNT(*) FROM ops_tickets WHERE idempotency_key = %s",
            (key,),
        ).fetchone()[0]
    assert cnt == 1

    # Concurrent double-submit with a fresh key
    key_conc = f"step3-conc-{uuid4()}"
    tracker.track_key(key_conc)
    payload = {"user_message": "I want a refund for order #4822.", "idempotency_key": key_conc}
    c1, c2 = await asyncio.gather(
        manager_client.post("/tickets/run", json=payload),
        manager_client.post("/tickets/run", json=payload),
    )
    codes = sorted([c1.status_code, c2.status_code])
    for resp in (c1, c2):
        if resp.status_code == 200:
            tracker.track_thread(resp.json()["thread_id"])
    assert codes in ([200, 200], [200, 409])
    if codes == [200, 200]:
        replays = [
            c1.headers.get("x-idempotent-replay"),
            c2.headers.get("x-idempotent-replay"),
        ]
        assert "true" in replays

    with psycopg.connect(DATABASE_URL) as conn:
        cnt_conc = conn.execute(
            "SELECT COUNT(*) FROM ops_tickets WHERE idempotency_key = %s",
            (key_conc,),
        ).fetchone()[0]
    assert cnt_conc == 1


@pytest.mark.asyncio
async def test_idempotency_cross_user_and_validation(
    manager_client: httpx.AsyncClient,
    agent_client: httpx.AsyncClient,
    tracker: CleanupTracker,
) -> None:
    # Malformed short key -> 422
    r_bad = await manager_client.post(
        "/tickets/run",
        json={"user_message": "Refund #4822", "idempotency_key": "abc"},
    )
    assert r_bad.status_code == 422

    # Header vs body mismatch -> 400
    r_mismatch = await manager_client.post(
        "/tickets/run",
        headers={"Idempotency-Key": "header-key-1234"},
        json={"user_message": "Refund #4822", "idempotency_key": "body-key-5678"},
    )
    assert r_mismatch.status_code == 400

    # Cross-user key reuse -> 409
    shared_key = f"step3-cross-{uuid4()}"
    tracker.track_key(shared_key)
    r_mgr = await manager_client.post(
        "/tickets/run",
        json={"user_message": "I want a refund for order #4822.", "idempotency_key": shared_key},
    )
    assert r_mgr.status_code == 200, r_mgr.text
    tracker.track_thread(r_mgr.json()["thread_id"])

    r_agt = await agent_client.post(
        "/tickets/run",
        json={"user_message": "I want a refund for order #4822.", "idempotency_key": shared_key},
    )
    assert r_agt.status_code == 409


@pytest.mark.asyncio
async def test_origin_csrf_protection(
    manager_client: httpx.AsyncClient,
    tracker: CleanupTracker,
) -> None:
    evil = {"Origin": "https://evil.example"}

    r_run_evil = await manager_client.post(
        "/tickets/run",
        headers=evil,
        json={"user_message": "Refund order #4822"},
    )
    assert r_run_evil.status_code == 403

    r_dec_evil = await manager_client.post(
        "/tickets/nonexistent-tid/decision",
        headers=evil,
        json={"approved": True, "reviewer_note": "Evil origin"},
    )
    assert r_dec_evil.status_code == 403

    r_out_evil = await manager_client.post("/auth/logout", headers=evil)
    assert r_out_evil.status_code == 403
    assert (await manager_client.get("/auth/me")).status_code == 200

    # Allowed origin succeeds
    r_ok = await manager_client.post(
        "/tickets/run",
        headers={"Origin": "http://127.0.0.1:3000"},
        json={"user_message": "I want a refund for order #4822."},
    )
    assert r_ok.status_code == 200, r_ok.text
    tracker.track_thread(r_ok.json()["thread_id"])

    # Proxy CSRF check
    async with httpx.AsyncClient(base_url=WEB_PROXY_URL, timeout=30.0) as proxy:
        await proxy.post(
            "/auth/login",
            json={"email": "priya.manager@opspilot.local", "password": DEMO_PASSWORD},
        )
        r_proxy_evil = await proxy.post(
            "/tickets/run",
            headers=evil,
            json={"user_message": "Refund order #4822"},
        )
        assert r_proxy_evil.status_code == 403


@pytest.mark.asyncio
async def test_pagination_tickets_and_audit_logs(
    manager_client: httpx.AsyncClient,
    tracker: CleanupTracker,
) -> None:
    # Seed 3 temporary ops_tickets directly so pagination test is 100% deterministic
    tids = [f"pagetest-{uuid4().hex[:8]}" for _ in range(3)]
    for t in tids:
        tracker.track_thread(t)

    with psycopg.connect(DATABASE_URL, autocommit=True) as conn:
        for idx, tid in enumerate(tids):
            conn.execute(
                """
                INSERT INTO ops_tickets (thread_id, order_id, user_message, status, updated_at)
                VALUES (%s, 4822, 'Pagination test', 'denied', NOW() + (%s || ' seconds')::interval)
                """,
                (tid, idx),
            )

    p1 = await manager_client.get("/tickets?limit=2&offset=0")
    assert p1.status_code == 200
    assert len(p1.json()) == 2
    assert int(p1.headers["x-total-count"]) >= 3
    assert p1.headers["x-has-more"] == "true"

    p2 = await manager_client.get("/tickets?limit=2&offset=2")
    assert p2.status_code == 200
    ids1 = {r["thread_id"] for r in p1.json()}
    ids2 = {r["thread_id"] for r in p2.json()}
    assert ids1.isdisjoint(ids2)

    # Invalid pagination bounds -> 422
    assert (await manager_client.get("/tickets?limit=500")).status_code == 422
    assert (await manager_client.get("/tickets?limit=0")).status_code == 422
    assert (await manager_client.get("/tickets?offset=-1")).status_code == 422
    assert (await manager_client.get("/audit-logs?limit=500")).status_code == 422

    # Proxy pagination header forwarding
    async with httpx.AsyncClient(base_url=WEB_PROXY_URL, timeout=15.0) as proxy:
        await proxy.post(
            "/auth/login",
            json={"email": "priya.manager@opspilot.local", "password": DEMO_PASSWORD},
        )
        rp = await proxy.get("/tickets?limit=2&offset=0")
        assert rp.status_code == 200
        assert int(rp.headers["x-total-count"]) >= 3
        assert rp.headers["x-has-more"] == "true"
