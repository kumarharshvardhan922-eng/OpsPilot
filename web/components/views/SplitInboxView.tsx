"use client";

import { useEffect, useState } from "react";
import type { DecisionPayload, Order, Ticket, User } from "@/lib/types";
import {
  evaluateOrderPolicy,
  formatDateTime,
  formatInr,
  humanAction,
  humanTier,
} from "@/lib/format";
import {
  getCheckpointAge,
  getCustomerClaimStats,
  getDbStateDiff,
} from "@/lib/insights";

interface SplitInboxViewProps {
  pendingTickets: Ticket[];
  orders: Order[];
  allTickets: Ticket[];
  user: User;
  onDecisionSuccess: () => Promise<void>;
}

export default function SplitInboxView({
  pendingTickets,
  orders,
  allTickets,
  user,
  onDecisionSuccess,
}: SplitInboxViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    pendingTickets[0]?.thread_id ?? null
  );
  const [detail, setDetail] = useState<Ticket | null>(null);
  const [note, setNote] = useState("");
  const [action, setAction] = useState<
    "issue_refund" | "create_replacement_order"
  >("issue_refund");
  const [confirmHighValue, setConfirmHighValue] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected =
    pendingTickets.find((t) => t.thread_id === selectedId) ??
    pendingTickets[0] ??
    null;

  useEffect(() => {
    if (!selected) return;
    let active = true;
    const id = setTimeout(() => {
      setNote("");
      setError(null);
      setConfirmHighValue(false);
      setAction(
        selected.triage_action === "create_replacement_order"
          ? "create_replacement_order"
          : "issue_refund"
      );
    }, 0);
    fetch(`/api/backend/tickets/${encodeURIComponent(selected.thread_id)}`, {
      cache: "no-store",
      credentials: "include",
    })
      .then(async (r) => {
        if (!active || !r.ok) return;
        const d = (await r.json()) as Ticket;
        if (active) setDetail(d);
      })
      .catch(() => {});
    return () => {
      active = false;
      clearTimeout(id);
    };
  }, [selected]);

  if (!selected) {
    return (
      <div
        className="rounded-2xl border p-8 text-center text-xs"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
          color: "var(--ink-muted)",
        }}
      >
        All caught up — zero pending checkpoints in Split Inbox.
      </div>
    );
  }

  const order = orders.find((o) => o.id === selected.order_id) ?? null;
  const policy = order ? evaluateOrderPolicy(order) : null;
  const claimStats = order
    ? getCustomerClaimStats(order.email, orders, allTickets)
    : null;
  const isHighValue = (selected.amount_inr ?? 0) > 5000;
  const roleBlocked =
    user.role === "auditor" ||
    ((isHighValue || selected.triage_action === "escalate_to_manager") &&
      user.role !== "ops_manager");

  async function handleDecision(approved: boolean) {
    if (!selected || roleBlocked) return;
    const trimmed = note.trim();
    if (!trimmed) {
      setError("Reviewer note required.");
      return;
    }
    if (approved && isHighValue && !confirmHighValue) {
      setConfirmHighValue(true);
      return;
    }
    setSubmitting(true);
    setError(null);
    const payload: DecisionPayload = {
      approved,
      reviewer_note: trimmed,
      ...(approved ? { action } : {}),
    };
    try {
      const res = await fetch(
        `/api/backend/tickets/${encodeURIComponent(selected.thread_id)}/decision`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) {
        setError(`HTTP ${res.status}: ${await res.text()}`);
        return;
      }
      await onDecisionSuccess();
    } finally {
      setSubmitting(false);
    }
  }

  const active = detail?.thread_id === selected.thread_id ? detail : selected;
  const evidence = active.evidence_trace ?? [];
  const timeline = active.timeline ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-12 items-start">
      {/* Left Queue */}
      <div
        className="lg:col-span-3 rounded-2xl border p-2 space-y-1.5 max-h-[600px] overflow-y-auto"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
        }}
      >
        {pendingTickets.map((t) => {
          const isSel = t.thread_id === selected.thread_id;
          const age = getCheckpointAge(t.created_at);
          return (
            <button
              key={t.thread_id}
              type="button"
              onClick={() => setSelectedId(t.thread_id)}
              className="w-full rounded-xl p-3 text-left text-xs transition-colors"
              style={{
                backgroundColor: isSel
                  ? "var(--brand-soft)"
                  : "var(--bg-recessed)",
                outline: isSel ? "2px solid var(--brand)" : "none",
              }}
            >
              <div className="flex items-center justify-between font-semibold tabular-nums">
                <span>Order #{t.order_id ?? "—"}</span>
                <span className="font-mono">{formatInr(t.amount_inr)}</span>
              </div>
              <div
                className="mt-1 flex items-center justify-between text-[11px]"
                style={{ color: "var(--ink-muted)" }}
              >
                <span>{humanAction(t.triage_action)}</span>
                <span className="tabular-nums">{age.label}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Center Evidence & Policy */}
      <div
        className="lg:col-span-5 rounded-2xl border p-4 space-y-4"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold tabular-nums">
            Order #{selected.order_id ?? "—"} · {formatInr(selected.amount_inr)}
          </div>
          {order && (
            <span
              className="rounded px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: "var(--accent-vip-soft)",
                color: "var(--accent-vip)",
              }}
            >
              {humanTier(order.tier)}
            </span>
          )}
        </div>

        {order && claimStats && (
          <div className="text-xs" style={{ color: "var(--ink-muted)" }}>
            {order.customer_name} · {claimStats.label}
          </div>
        )}

        <p className="text-xs leading-relaxed" style={{ color: "var(--ink-muted)" }}>
          {selected.summary}
        </p>

        {policy && (
          <div
            className="rounded-xl p-3 text-xs space-y-1"
            style={{ backgroundColor: "var(--bg-recessed)" }}
          >
            <div className="font-semibold">Policy Check</div>
            <div>{policy.headline}</div>
          </div>
        )}

        <div className="space-y-2">
          <div className="text-xs font-semibold">
            Evidence Checked ({evidence.length})
          </div>
          {evidence.map((ev, i) => (
            <div
              key={`${ev.tool}-${i}`}
              className="rounded-lg p-2.5 text-[11px]"
              style={{ backgroundColor: "var(--bg-recessed)" }}
            >
              <div className="font-mono font-semibold">{ev.tool}</div>
              <div className="truncate" style={{ color: "var(--ink-muted)" }}>
                {typeof ev.result === "string"
                  ? ev.result
                  : JSON.stringify(ev.result)}
              </div>
            </div>
          ))}
        </div>

        {timeline.length > 0 && (
          <div className="space-y-1.5 text-[11px]">
            <div className="text-xs font-semibold">Timeline</div>
            {timeline.map((tl, idx) => (
              <div key={idx} className="flex justify-between gap-2">
                <span>{tl.event}</span>
                <span className="font-mono tabular-nums" style={{ color: "var(--ink-muted)" }}>
                  {formatDateTime(tl.at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right Sticky Decision Rail */}
      <div
        className="lg:col-span-4 rounded-2xl border p-4 space-y-3"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <div className="text-xs font-semibold">Decision &amp; DB Diff</div>
        <div
          className="rounded-xl p-3 font-mono text-[11px] tabular-nums"
          style={{ backgroundColor: "var(--bg-recessed)" }}
        >
          {getDbStateDiff(selected, order, action)}
        </div>

        {roleBlocked && (
          <div
            className="rounded-lg p-2.5 text-xs font-medium"
            style={{
              backgroundColor: "var(--accent-review-soft)",
              color: "var(--accent-review)",
            }}
          >
            Manager role required above ₹5,000.
          </div>
        )}

        <select
          value={action}
          disabled={roleBlocked || submitting}
          onChange={(e) => {
            setConfirmHighValue(false);
            setAction(
              e.target.value as "issue_refund" | "create_replacement_order"
            );
          }}
          className="w-full rounded-lg border px-2.5 py-2 text-xs"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: "var(--border-hairline)",
          }}
        >
          <option value="issue_refund">Issue Refund</option>
          <option value="create_replacement_order">
            Create Replacement Order
          </option>
        </select>

        <textarea
          rows={3}
          disabled={roleBlocked || submitting}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Required reviewer note..."
          className="w-full rounded-lg border px-2.5 py-2 text-xs"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: "var(--border-hairline)",
          }}
        />

        {error && (
          <div className="text-xs" style={{ color: "var(--accent-blocked)" }}>
            {error}
          </div>
        )}

        <div className="flex items-center gap-2">
          {confirmHighValue ? (
            <button
              type="button"
              onClick={() => setConfirmHighValue(false)}
              className="rounded-lg px-2.5 py-2 text-xs"
              style={{ color: "var(--ink-muted)" }}
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              disabled={roleBlocked || submitting}
              onClick={() => void handleDecision(false)}
              className="flex-1 rounded-lg py-2 text-xs font-semibold text-white disabled:opacity-45"
              style={{ backgroundColor: "var(--accent-blocked)" }}
            >
              Reject
            </button>
          )}
          <button
            type="button"
            disabled={roleBlocked || submitting}
            onClick={() => void handleDecision(true)}
            className="flex-1 rounded-lg py-2 text-xs font-semibold text-white tabular-nums disabled:opacity-45"
            style={{
              backgroundColor: confirmHighValue
                ? "var(--accent-review)"
                : "var(--accent-approved)",
            }}
          >
            {submitting
              ? "Working…"
              : confirmHighValue
              ? `Confirm ${formatInr(selected.amount_inr)}`
              : "Approve"}
          </button>
        </div>
      </div>
    </div>
  );
}
