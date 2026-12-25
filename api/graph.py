from __future__ import annotations

import asyncio
import json
import logging
import os
from datetime import datetime, timezone
from typing import Any, Literal, TypedDict

# pyrefly: ignore[missing-import]
from langgraph.graph import END, START, StateGraph
# pyrefly: ignore[missing-import]
from langgraph.types import Command, interrupt
# pyrefly: ignore[missing-import]
from mcp.client import Client
from pydantic import BaseModel, Field
# pyrefly: ignore[missing-import]
from pydantic_ai import Agent
# pyrefly: ignore[missing-import]
from pydantic_ai.capabilities import MCP
# pyrefly: ignore[missing-import]
from pydantic_ai.exceptions import ModelHTTPError
# pyrefly: ignore[missing-import]
from pydantic_ai.messages import ToolCallPart, ToolReturnPart

logger = logging.getLogger("opspilot.graph")

READ_ONLY_TOOLS = ["get_order", "get_customer_history", "get_refund_policy"]
ALLOWED_WRITE_TOOLS = {"issue_refund", "create_replacement_order"}


class TriageDecision(BaseModel):
    """Structured triage output produced by the read-only Pydantic AI agent."""

    order_found: bool
    order_id: int | None = None
    amount_inr: int | None = None
    recommended_action: Literal[
        "issue_refund",
        "create_replacement_order",
        "escalate_to_manager",
        "deny",
        "ask_for_order_id",
    ]
    summary: str


class ApprovalDecision(BaseModel):
    """Human reviewer decision supplied via LangGraph interrupt/resume."""

    approved: bool
    reviewer_note: str = Field(
        min_length=1,
        max_length=500,
        description="Required reason for approving or rejecting",
    )
    action: Literal["issue_refund", "create_replacement_order"] | None = None


class OpsPilotState(TypedDict, total=False):
    """LangGraph state persisted by AsyncPostgresSaver."""

    thread_id: str
    user_message: str
    order_found: bool
    order_id: int | None
    amount_inr: int | None
    triage_action: str
    summary: str
    approved: bool | None
    reviewer_note: str | None
    executed_action: str | None
    execution_result: str | None
    final_status: str
    error: str | None
    evidence_trace: list[dict[str, Any]]


def build_triage_agent(model_name: str, mcp_url: str) -> Agent[None, TriageDecision]:
    """Create a Pydantic AI triage agent restricted to read-only MCP tools."""
    read_only_mcp = MCP(
        url=mcp_url,
        id="opspilot-read-only",
        allowed_tools=READ_ONLY_TOOLS,
    )
    return Agent(
        model_name,
        output_type=TriageDecision,
        capabilities=[read_only_mcp],
        instructions=(
            "You are OpsPilot's customer support triage specialist. "
            "Always inspect the order with get_order, check get_refund_policy, and "
            "check get_customer_history when customer_id is available before deciding. "
            "Never invent or guess order details.\n"
            "- If no order ID is provided or the order does not exist, set order_found=false "
            "and recommended_action='ask_for_order_id'.\n"
            "- If the order is already 'refunded' or 'replacement_created', or if the return "
            "window has expired (standard > 7 days since delivery, vip > 14 days since delivery), "
            "set recommended_action='deny'.\n"
            "- If the order is eligible and amount_inr > 5000, set "
            "recommended_action='escalate_to_manager'.\n"
            "- If the order is eligible and amount_inr <= 5000, set recommended_action to "
            "'issue_refund' or 'create_replacement_order' matching the customer's request."
        ),
    )


def _truncate_value(val: Any, max_len: int = 2000) -> Any:
    if isinstance(val, str):
        return val if len(val) <= max_len else val[:max_len] + "...(truncated)"
    if isinstance(val, dict):
        return {k: _truncate_value(v, max_len) for k, v in val.items()}
    if isinstance(val, list):
        return [_truncate_value(v, max_len) for v in val]
    return val


def _extract_evidence_trace(messages: list[Any]) -> list[dict[str, Any]]:
    calls: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    allowed = set(READ_ONLY_TOOLS)

    for msg in messages:
        for part in getattr(msg, "parts", []):
            if isinstance(part, ToolCallPart) and part.tool_name in allowed:
                raw_args = part.args
                if isinstance(raw_args, str):
                    try:
                        parsed_args = json.loads(raw_args)
                    except Exception:
                        parsed_args = raw_args
                else:
                    parsed_args = raw_args
                cid = part.tool_call_id or f"call-{len(order)}"
                calls[cid] = {
                    "tool": part.tool_name,
                    "args": _truncate_value(parsed_args),
                    "result": None,
                    "recorded_at": datetime.now(timezone.utc).isoformat(),
                }
                order.append(cid)
            elif isinstance(part, ToolReturnPart) and part.tool_name in allowed:
                cid = part.tool_call_id
                if cid and cid in calls:
                    calls[cid]["result"] = _truncate_value(part.content)
                    if getattr(part, "timestamp", None):
                        calls[cid]["recorded_at"] = part.timestamp.isoformat()

    return [calls[cid] for cid in order]


def _extract_tool_names(messages: list[Any]) -> list[str]:
    names: list[str] = []
    for msg in messages:
        for part in getattr(msg, "parts", []):
            if isinstance(part, ToolCallPart):
                names.append(part.tool_name)
    return names


def build_graph(checkpointer: Any, mcp_url: str, model_name: str | None = None) -> Any:
    """Compile the OpsPilot LangGraph workflow with PostgreSQL checkpointing."""
    resolved_model = model_name or os.getenv("GEMINI_MODEL", "google:gemini-4-hydrogen")
    triage_agent = build_triage_agent(resolved_model, mcp_url)

    async def triage_order(state: OpsPilotState) -> dict[str, Any]:
        last_exc: Exception | None = None
        result = None
        for attempt in range(4):
            try:
                result = await triage_agent.run(state["user_message"])
                break
            except ModelHTTPError as exc:
                last_exc = exc
                if exc.status_code not in (429, 500, 502, 503, 504) or attempt == 3:
                    raise
                delay = 2 ** (attempt + 1)
                logger.warning(
                    "Transient model error (%s) on attempt %d, retrying in %ds",
                    exc.status_code,
                    attempt + 1,
                    delay,
                )
                await asyncio.sleep(delay)
        if result is None and last_exc is not None:
            raise last_exc
        called_tools = _extract_tool_names(result.all_messages())
        evidence_trace = _extract_evidence_trace(result.new_messages())
        logger.info("triage_order called read-only tools: %s", called_tools)
        decision = result.output
        return {
            "order_found": decision.order_found,
            "order_id": decision.order_id,
            "amount_inr": decision.amount_inr,
            "triage_action": decision.recommended_action,
            "summary": decision.summary,
            "evidence_trace": evidence_trace,
        }

    async def human_approval(
        state: OpsPilotState,
    ) -> Command[Literal["execute_action", "finalize_response"]]:
        proposed_action = (
            "create_replacement_order"
            if state.get("triage_action") == "create_replacement_order"
            else "issue_refund"
        )
        payload = {
            "thread_id": state.get("thread_id"),
            "order_id": state.get("order_id"),
            "proposed_action": proposed_action,
            "amount_inr": state.get("amount_inr"),
            "summary": state.get("summary"),
            "question": (
                f"Approve {proposed_action} for order #{state.get('order_id')} "
                f"(INR {state.get('amount_inr')})?"
            ),
        }
        decision_raw = interrupt(payload, response_schema=ApprovalDecision)
        decision = ApprovalDecision.model_validate(decision_raw)

        if decision.approved:
            chosen_action = decision.action or proposed_action
            return Command(
                goto="execute_action",
                update={
                    "approved": True,
                    "reviewer_note": decision.reviewer_note,
                    "executed_action": chosen_action,
                },
            )

        return Command(
            goto="finalize_response",
            update={
                "approved": False,
                "reviewer_note": decision.reviewer_note,
                "execution_result": "Rejected by human reviewer; no database change was made.",
                "final_status": "rejected",
            },
        )

    async def execute_action(state: OpsPilotState) -> dict[str, Any]:
        tool_name = state.get("executed_action") or "issue_refund"
        if tool_name not in ALLOWED_WRITE_TOOLS:
            return {
                "error": f"Disallowed write tool: {tool_name}",
                "execution_result": f"Disallowed write tool: {tool_name}",
                "final_status": "failed",
            }

        order_id = state.get("order_id")
        if not isinstance(order_id, int) or order_id <= 0:
            return {
                "error": "Missing or invalid order_id for execution.",
                "execution_result": "Missing or invalid order_id for execution.",
                "final_status": "failed",
            }

        reviewer_note = state.get("reviewer_note") or "Approved by reviewer"
        try:
            async with Client(mcp_url) as client:
                res = await client.call_tool(
                    tool_name,
                    {
                        "order_id": order_id,
                        "reviewer_note": reviewer_note,
                        "actor": "human",
                    },
                )
        except Exception as exc:
            msg = f"MCP call failed: {exc}"
            return {"error": msg, "execution_result": msg, "final_status": "failed"}

        text_parts = [getattr(c, "text", str(c)) for c in (res.content or [])]
        if res.is_error:
            err_text = " ".join(text_parts) or "Unknown MCP tool error"
            return {
                "error": err_text,
                "execution_result": err_text,
                "final_status": "failed",
            }

        data = res.structured_content or {}
        new_status = data.get("new_status", "updated")
        audit_log_id = data.get("audit_log_id")
        return {
            "execution_result": (
                f"Executed {tool_name} for order #{order_id}: "
                f"new_status={new_status}, audit_log_id={audit_log_id}."
            ),
            "final_status": "approved",
        }

    async def finalize_response(state: OpsPilotState) -> dict[str, Any]:
        final_status = state.get("final_status")
        if not final_status:
            triage_action = state.get("triage_action")
            if triage_action == "ask_for_order_id":
                final_status = "needs_info"
            elif triage_action == "deny":
                final_status = "denied"
            else:
                final_status = "failed"

        return {
            "final_status": final_status,
            "execution_result": (
                state.get("execution_result") or state.get("summary") or "Completed."
            ),
        }

    def route_after_triage(
        state: OpsPilotState,
    ) -> Literal["human_approval", "finalize_response"]:
        action = state.get("triage_action")
        if action in {"issue_refund", "create_replacement_order", "escalate_to_manager"}:
            return "human_approval"
        return "finalize_response"

    builder = StateGraph(OpsPilotState)
    builder.add_node("triage_order", triage_order)
    builder.add_node("human_approval", human_approval)
    builder.add_node("execute_action", execute_action)
    builder.add_node("finalize_response", finalize_response)

    builder.add_edge(START, "triage_order")
    builder.add_conditional_edges("triage_order", route_after_triage)
    builder.add_edge("execute_action", "finalize_response")
    builder.add_edge("finalize_response", END)

    return builder.compile(checkpointer=checkpointer)
