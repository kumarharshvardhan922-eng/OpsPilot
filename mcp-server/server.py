from __future__ import annotations

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Annotated, Any, Literal

# pyrefly: ignore[missing-import]
import asyncpg
# pyrefly: ignore[missing-import]
from mcp.server.mcpserver import Context, MCPServer
# pyrefly: ignore[missing-import]
from mcp.server.mcpserver.exceptions import ToolError
# pyrefly: ignore[missing-import]
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import Field

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://opspilot:opspilot_local_dev@127.0.0.1:5432/opspilot",
)
MCP_HOST = os.getenv("MCP_HOST", "0.0.0.0")
MCP_PORT = int(os.getenv("MCP_PORT", "8001"))

_default_allowed_hosts = "mcp:*,mcp:8001,127.0.0.1:*,localhost:*,*.vercel.app"
MCP_ALLOWED_HOSTS = [
    h.strip()
    for h in os.getenv("MCP_ALLOWED_HOSTS", _default_allowed_hosts).split(",")
    if h.strip()
]
MCP_VALIDATE_HOST = os.getenv("MCP_VALIDATE_HOST", "true").lower() == "true"
MCP_VALIDATE_ORIGIN = os.getenv("MCP_VALIDATE_ORIGIN", "false").lower() == "true"
DB_DISABLE_PREPARED_STATEMENTS = (
    os.getenv("DB_DISABLE_PREPARED_STATEMENTS", "false").lower() == "true"
    or "-pooler" in DATABASE_URL
)
DB_POOL_MIN_SIZE = int(os.getenv("DB_POOL_MIN_SIZE", "1"))
DB_POOL_MAX_SIZE = int(os.getenv("DB_POOL_MAX_SIZE", "5"))

POLICY_TEXT = (
    "1. Standard customers: eligible within 7 days of delivery.\n"
    "2. VIP customers: eligible within 14 days of delivery.\n"
    "3. Orders over INR 5000 require manager escalation.\n"
    "4. Already refunded or replaced orders cannot be refunded or replaced again."
)


@dataclass
class AppContext:
    """Lifespan context holding the shared asyncpg connection pool."""

    pool: asyncpg.Pool


@asynccontextmanager
async def app_lifespan(server: MCPServer) -> AsyncIterator[AppContext]:
    """Create and cleanly close the PostgreSQL connection pool."""
    pool_kwargs: dict[str, Any] = {
        "min_size": DB_POOL_MIN_SIZE,
        "max_size": DB_POOL_MAX_SIZE,
    }
    if DB_DISABLE_PREPARED_STATEMENTS:
        pool_kwargs["statement_cache_size"] = 0
    pool = await asyncpg.create_pool(DATABASE_URL, **pool_kwargs)
    try:
        yield AppContext(pool=pool)
    finally:
        await pool.close()


mcp = MCPServer(
    "OpsPilot-MCP",
    instructions=(
        "OpsPilot customer support tools and refund policy resource. "
        "Use read tools to inspect orders and history before executing refunds or replacements."
    ),
    lifespan=app_lifespan,
)


@mcp.resource("policy://refund-rules")
def refund_policy_resource() -> str:
    """Expose the refund and replacement policy as an MCP resource."""
    return POLICY_TEXT


@mcp.tool()
def get_refund_policy() -> str:
    """Return the official OpsPilot refund and replacement policy rules."""
    return POLICY_TEXT


@mcp.tool()
async def get_order(
    order_id: Annotated[int, Field(gt=0, description="Numeric order ID, e.g., 4821")],
    ctx: Context[AppContext],
) -> dict[str, Any]:
    """Fetch a single order joined with its customer record and delivery age in days."""
    pool = ctx.request_context.lifespan_context.pool
    row = await pool.fetchrow(
        """
        SELECT
            o.id AS order_id,
            o.item_name AS item,
            o.amount_inr,
            o.status,
            o.delivered_at,
            EXTRACT(DAY FROM (NOW() - o.delivered_at))::int AS days_since_delivery,
            c.id AS customer_id,
            c.name AS customer_name,
            c.email,
            c.tier
        FROM orders o
        JOIN customers c ON c.id = o.customer_id
        WHERE o.id = $1
        """,
        order_id,
    )
    if row is None:
        raise ToolError(f"Order #{order_id} was not found. Ask the user to verify the ID.")

    return {
        "order_id": row["order_id"],
        "item": row["item"],
        "amount_inr": row["amount_inr"],
        "status": row["status"],
        "delivered_at": row["delivered_at"].isoformat(),
        "days_since_delivery": row["days_since_delivery"],
        "customer_id": row["customer_id"],
        "customer_name": row["customer_name"],
        "email": row["email"],
        "tier": row["tier"],
    }


@mcp.tool()
async def get_customer_history(
    customer_id: Annotated[int, Field(gt=0, description="Numeric customer ID")],
    ctx: Context[AppContext],
) -> list[dict[str, Any]]:
    """Fetch all orders for a customer ordered from most recent delivery to oldest."""
    pool = ctx.request_context.lifespan_context.pool
    rows = await pool.fetch(
        """
        SELECT
            id AS order_id,
            item_name AS item,
            amount_inr,
            status,
            delivered_at,
            EXTRACT(DAY FROM (NOW() - delivered_at))::int AS days_since_delivery
        FROM orders
        WHERE customer_id = $1
        ORDER BY delivered_at DESC
        """,
        customer_id,
    )
    if not rows:
        raise ToolError(f"No order history found for customer_id={customer_id}.")

    return [
        {
            "order_id": row["order_id"],
            "item": row["item"],
            "amount_inr": row["amount_inr"],
            "status": row["status"],
            "delivered_at": row["delivered_at"].isoformat(),
            "days_since_delivery": row["days_since_delivery"],
        }
        for row in rows
    ]


async def _execute_order_action(
    pool: asyncpg.Pool,
    order_id: int,
    new_status: Literal["refunded", "replacement_created"],
    action: Literal["issue_refund", "create_replacement_order"],
    reviewer_note: str,
    actor: Literal["human", "agent"],
) -> dict[str, Any]:
    """Atomically transition a delivered order and record an audit log entry."""
    async with pool.acquire() as conn:
        async with conn.transaction():
            row = await conn.fetchrow(
                "SELECT id, status, amount_inr FROM orders WHERE id = $1 FOR UPDATE",
                order_id,
            )
            if row is None:
                raise ToolError(f"Order #{order_id} was not found.")

            current_status = row["status"]
            if current_status != "delivered":
                raise ToolError(
                    f"Order #{order_id} is already '{current_status}' and cannot be processed again."
                )

            await conn.execute(
                "UPDATE orders SET status = $1 WHERE id = $2",
                new_status,
                order_id,
            )
            audit_id = await conn.fetchval(
                """
                INSERT INTO audit_logs (order_id, actor, action, details)
                VALUES ($1, $2, $3, $4)
                RETURNING id
                """,
                order_id,
                actor,
                action,
                reviewer_note,
            )

    return {
        "order_id": order_id,
        "new_status": new_status,
        "amount_inr": row["amount_inr"],
        "audit_log_id": audit_id,
    }


@mcp.tool()
async def issue_refund(
    order_id: Annotated[int, Field(gt=0, description="Numeric order ID")],
    reviewer_note: Annotated[
        str, Field(min_length=1, description="Human reviewer note or reason")
    ],
    ctx: Context[AppContext],
    actor: Literal["human", "agent"] = "human",
) -> dict[str, Any]:
    """Refund a delivered order inside a database transaction and write an audit log."""
    pool = ctx.request_context.lifespan_context.pool
    return await _execute_order_action(
        pool=pool,
        order_id=order_id,
        new_status="refunded",
        action="issue_refund",
        reviewer_note=reviewer_note,
        actor=actor,
    )


@mcp.tool()
async def create_replacement_order(
    order_id: Annotated[int, Field(gt=0, description="Numeric order ID")],
    reviewer_note: Annotated[
        str, Field(min_length=1, description="Human reviewer note or reason")
    ],
    ctx: Context[AppContext],
    actor: Literal["human", "agent"] = "human",
) -> dict[str, Any]:
    """Create a replacement for a delivered order inside a transaction and write an audit log."""
    pool = ctx.request_context.lifespan_context.pool
    return await _execute_order_action(
        pool=pool,
        order_id=order_id,
        new_status="replacement_created",
        action="create_replacement_order",
        reviewer_note=reviewer_note,
        actor=actor,
    )


transport_security = TransportSecuritySettings(
    enable_dns_rebinding_protection=MCP_VALIDATE_HOST,
    allowed_hosts=MCP_ALLOWED_HOSTS,
    allowed_origins=[
        "http://mcp:*",
        "http://127.0.0.1:*",
        "http://localhost:*",
        "https://*.vercel.app",
    ],
    validate_host=MCP_VALIDATE_HOST,
    validate_origin=MCP_VALIDATE_ORIGIN,
)

# ASGI app for Vercel Services (`entrypoint: "server:app"`)
app = mcp.streamable_http_app(
    streamable_http_path="/mcp",
    stateless_http=True,
    json_response=True,
    transport_security=transport_security,
)


if __name__ == "__main__":
    mcp.run(
        transport="streamable-http",
        host=MCP_HOST,
        port=MCP_PORT,
        stateless_http=True,
        json_response=True,
        transport_security=transport_security,
    )
