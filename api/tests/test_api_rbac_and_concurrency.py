from __future__ import annotations

import asyncio
import sys
from pathlib import Path

import httpx
import psycopg
import pytest
from pydantic_ai import RunContext
from pydantic_ai.usage import RunUsage

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from graph import READ_ONLY_TOOLS, build_triage_agent  # noqa: E402
from tests.conftest import (  # noqa: E402
    DATABASE_URL,
    DEMO_PASSWORD,
    WEB_PROXY_URL,
    CleanupTracker,
)


@pytest.mark.asyncio
async def test_health_and_unauthenticated_401(anon_client: httpx.AsyncClient) -> None:
    h = await anon_client.get("/health")
    assert h.status_code == 200
    body = h.json()
    assert body["status"] == "ok"
    assert body["postgres"] == "ok"
    assert body["mcp"] == "ok"

    for method, path in [
        ("GET", "/orders"),
        ("GET", "/tickets"),
        ("GET", "/audit-logs"),
        ("GET", "/auth/me"),
    ]:
        r = await anon_client.request(method, path)
        assert r.status_code == 401, f"{path} returned {r.status_code}"

    r_run = await anon_client.post(
        "/tickets/run", json={"user_message": "Refund order #4821"}
    )
    assert r_run.status_code == 401

    r_bad = await anon_client.post(
        "/auth/login",
        json={"email": "priya.manager@opspilot.local", "password": "WrongPassword!"},
    )
    assert r_bad.status_code == 401


@pytest.mark.asyncio
async def test_auditor_rbac(auditor_client: httpx.AsyncClient) -> None:
    assert (await auditor_client.get("/orders")).status_code == 200
    assert (await auditor_client.get("/tickets")).status_code == 200
    assert (await auditor_client.get("/audit-logs")).status_code == 200

    r_run = await auditor_client.post(
        "/tickets/run", json={"user_message": "Refund order #4821"}
    )
    assert r_run.status_code == 403


@pytest.mark.asyncio
async def test_triage_agent_readonly_guardrail() -> None:
    agent = build_triage_agent(
        "test", "http://127.0.0.1:8001/mcp"
    )
    ts = agent.root_capability.get_toolset()
    ctx = RunContext(deps=None, model=agent.model, usage=RunUsage())
    async with ts:
        tools = await ts.get_tools(ctx)
    names = set(tools.keys())
    assert names == set(READ_ONLY_TOOLS)
    assert "issue_refund" not in names
    assert "create_replacement_order" not in names


@pytest.mark.asyncio
async def test_agent_and_manager_rbac_plus_evidence(
    agent_client: httpx.AsyncClient,
    manager_client: httpx.AsyncClient,
    tracker: CleanupTracker,
) -> None:
    # 1) Support agent submits #4824 (> INR 5,000) -> pending_approval
    r_4824 = await agent_client.post(
        "/tickets/run",
        json={"user_message": "My order #4824 4K monitor arrived cracked. Refund it please."},
    )
    assert r_4824.status_code == 200, r_4824.text
    d_4824 = r_4824.json()
    tid_4824 = d_4824["thread_id"]
    tracker.track_thread(tid_4824)
    assert d_4824["status"] == "pending_approval"

    # Support agent cannot approve > 5,000 -> 403
    r_agt_dec = await agent_client.post(
        f"/tickets/{tid_4824}/decision",
        json={"approved": True, "reviewer_note": "Agent attempt above limit"},
    )
    assert r_agt_dec.status_code == 403

    orders_mid = (await agent_client.get("/orders")).json()
    o4824_mid = next(o for o in orders_mid if o["id"] == 4824)
    assert o4824_mid["status"] == "delivered"

    # Empty reviewer_note -> 422
    r_422 = await manager_client.post(
        f"/tickets/{tid_4824}/decision",
        json={"approved": True, "reviewer_note": ""},
    )
    assert r_422.status_code == 422

    # Manager approves #4824 -> 200
    r_mgr_dec = await manager_client.post(
        f"/tickets/{tid_4824}/decision",
        json={"approved": True, "reviewer_note": "Manager verified crack photo"},
    )
    assert r_mgr_dec.status_code == 200, r_mgr_dec.text
    assert r_mgr_dec.json()["status"] == "approved"

    # Verify evidence_trace & timeline on GET /tickets/{id}
    detail = (await manager_client.get(f"/tickets/{tid_4824}")).json()
    evidence_tools = {e["tool"] for e in (detail.get("evidence_trace") or [])}
    assert evidence_tools.issubset(set(READ_ONLY_TOOLS))
    assert len(evidence_tools) >= 1
    events = [t["event"] for t in (detail.get("timeline") or [])]
    assert events == [
        "submitted",
        "triage_completed",
        "paused_for_approval",
        "approved",
        "db_updated",
    ]

    # 2) Support agent submits & approves #4821 (<= INR 5,000) -> 200
    r_4821 = await agent_client.post(
        "/tickets/run",
        json={"user_message": "Order #4821 mechanical keyboard arrived damaged. Refund please."},
    )
    assert r_4821.status_code == 200, r_4821.text
    tid_4821 = r_4821.json()["thread_id"]
    tracker.track_thread(tid_4821)
    assert r_4821.json()["status"] == "pending_approval"

    r_agt_ok = await agent_client.post(
        f"/tickets/{tid_4821}/decision",
        json={"approved": True, "reviewer_note": "Within 7-day standard window"},
    )
    assert r_agt_ok.status_code == 200, r_agt_ok.text
    assert r_agt_ok.json()["status"] == "approved"


@pytest.mark.asyncio
async def test_concurrent_double_click_returns_200_and_409(
    manager_client: httpx.AsyncClient,
    tracker: CleanupTracker,
) -> None:
    r_run = await manager_client.post(
        "/tickets/run",
        json={"user_message": "Refund order #4824 due to cracked panel."},
    )
    assert r_run.status_code == 200, r_run.text
    tid = r_run.json()["thread_id"]
    tracker.track_thread(tid)
    assert r_run.json()["status"] == "pending_approval"

    payload = {"approved": True, "reviewer_note": "Concurrent race check"}
    r1, r2 = await asyncio.gather(
        manager_client.post(f"/tickets/{tid}/decision", json=payload),
        manager_client.post(f"/tickets/{tid}/decision", json=payload),
    )
    assert sorted([r1.status_code, r2.status_code]) == [200, 409]

    with psycopg.connect(DATABASE_URL) as conn:
        count = conn.execute(
            "SELECT COUNT(*) FROM audit_logs WHERE order_id = 4824"
        ).fetchone()[0]
    assert count == 1


@pytest.mark.asyncio
async def test_web_proxy_auth_parity() -> None:
    async with httpx.AsyncClient(base_url=WEB_PROXY_URL, timeout=15.0) as client:
        r_anon = await client.get("/orders")
        assert r_anon.status_code == 401

        r_login = await client.post(
            "/auth/login",
            json={
                "email": "priya.manager@opspilot.local",
                "password": DEMO_PASSWORD,
            },
        )
        assert r_login.status_code == 200
        assert (await client.get("/auth/me")).status_code == 200
