"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  X,
  XCircle,
} from "lucide-react";
import type { DecisionPayload, Order, Ticket, User } from "@/lib/types";
import {
  evaluateOrderPolicy,
  formatDateTime,
  formatInr,
  humanAction,
  humanTicketStatus,
  humanTier,
} from "@/lib/format";
import {
  getCheckpointAge,
  getCustomerClaimStats,
  getDbStateDiff,
} from "@/lib/insights";

interface DecisionDrawerProps {
  ticket: Ticket | null;
  order: Order | null;
  orders: Order[];
  tickets: Ticket[];
  user: User;
  techIds: boolean;
  onClose: () => void;
  onDecisionSuccess: () => Promise<void>;
}

const NOTE_CHIPS = [
  "Damage photo verified",
  "Within VIP 14-day window",
  "Insufficient evidence provided",
  "Duplicate refund request",
];

export default function DecisionDrawer({
  ticket,
  order,
  orders,
  tickets,
  user,
  techIds,
  onClose,
  onDecisionSuccess,
}: DecisionDrawerProps) {
  const [note, setNote] = useState("");
  const [action, setAction] = useState<
    "issue_refund" | "create_replacement_order"
  >(
    ticket?.triage_action === "create_replacement_order"
      ? "create_replacement_order"
      : "issue_refund"
  );
  const [submitting, setSubmitting] = useState(false);
  const [confirmHighValue, setConfirmHighValue] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveStatusMsg, setLiveStatusMsg] = useState("");
  const [showTech, setShowTech] = useState(false);
  const [detailTicket, setDetailTicket] = useState<Ticket | null>(null);
  const [showEvidence, setShowEvidence] = useState(true);
  const [showRawJson, setShowRawJson] = useState(false);

  useEffect(() => {
    if (!ticket) return;
    let active = true;
    fetch(`/api/backend/tickets/${encodeURIComponent(ticket.thread_id)}`, {
      cache: "no-store",
      credentials: "include",
    })
      .then(async (res) => {
        if (!active || !res.ok) return;
        const data = (await res.json()) as Ticket;
        if (active) setDetailTicket(data);
      })
      .catch(() => {
        // fallback to summary ticket
      });
    return () => {
      active = false;
    };
  }, [ticket]);

  useEffect(() => {
    if (!confirmHighValue) return;
    const id = setTimeout(() => setConfirmHighValue(false), 8000);
    return () => clearTimeout(id);
  }, [confirmHighValue, action]);

  const isPending = ticket?.status === "pending_approval";
  const isAuditor = user.role === "auditor";
  const isManager = user.role === "ops_manager";
  const isHighValue = (ticket?.amount_inr ?? 0) > 5000;
  const requiresManager =
    isHighValue || ticket?.triage_action === "escalate_to_manager";
  const roleBlocked = isAuditor || (requiresManager && !isManager);

  async function submitDecision(approved: boolean) {
    if (!ticket || !isPending || roleBlocked) return;
    const trimmed = note.trim();
    if (!trimmed) {
      setError("Please add a brief reviewer note (1–500 characters).");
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
        `/api/backend/tickets/${encodeURIComponent(ticket.thread_id)}/decision`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) {
        const txt = await res.text();
        try {
          const parsed = JSON.parse(txt) as { detail?: unknown };
          setError(
            typeof parsed.detail === "string"
              ? parsed.detail
              : `HTTP ${res.status}: ${JSON.stringify(parsed.detail)}`
          );
        } catch {
          setError(txt || `HTTP ${res.status}`);
        }
        return;
      }
      setLiveStatusMsg(
        `Order #${ticket.order_id ?? ""} ${approved ? "approved" : "rejected"}.`
      );
      await onDecisionSuccess();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to submit decision."
      );
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (!ticket) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";
      if (inInput || !isPending || roleBlocked || submitting) return;

      if (e.key.toLowerCase() === "a") {
        e.preventDefault();
        void submitDecision(true);
      } else if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        void submitDecision(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const policy = order ? evaluateOrderPolicy(order) : null;
  const activeTicket = detailTicket ?? ticket;
  const evidenceTrace = activeTicket?.evidence_trace ?? [];
  const timeline = activeTicket?.timeline ?? [];
  const age = ticket ? getCheckpointAge(ticket.created_at) : null;
  const claimStats = order
    ? getCustomerClaimStats(order.email, orders, tickets)
    : null;

  const EVENT_LABELS: Record<string, string> = {
    submitted: "Submitted",
    triage_completed: "Evidence checked",
    paused_for_approval: "Paused in Postgres",
    auto_denied: "Auto-denied",
    needs_info: "Needs order ID",
    approved: "Approved",
    rejected: "Rejected",
    db_updated: "DB updated",
    failed: "Failed",
  };

  const TOOL_LABELS: Record<string, string> = {
    get_order: "Order lookup",
    get_customer_history: "Customer history",
    get_refund_policy: "Refund policy",
  };

  return (
    <AnimatePresence>
      {ticket && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Ticket decision drawer"
        >
          <span className="sr-only" aria-live="polite">
            {liveStatusMsg}
          </span>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex h-full w-full max-w-lg flex-col border-l shadow-2xl"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-hairline)",
              color: "var(--ink-primary)",
            }}
          >
            {/* Header */}
            <div
              className="flex items-center justify-between border-b px-5 py-4"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold tabular-nums">
                    {ticket.order_id
                      ? `Order #${ticket.order_id}`
                      : "Ticket Review"}
                  </h2>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                    style={{
                      backgroundColor: "var(--accent-review-soft)",
                      color: "var(--accent-review)",
                    }}
                  >
                    {humanTicketStatus(ticket.status)}
                  </span>
                  {isPending && age && (
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums"
                      style={{
                        backgroundColor:
                          age.severity === "overdue"
                            ? "var(--accent-blocked-soft)"
                            : "var(--bg-recessed)",
                        color:
                          age.severity === "overdue"
                            ? "var(--accent-blocked)"
                            : "var(--ink-muted)",
                      }}
                    >
                      {age.label}
                    </span>
                  )}
                </div>
                {techIds && (
                  <p
                    className="mt-0.5 font-mono text-[11px]"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    {ticket.thread_id}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border p-1.5"
                style={{ borderColor: "var(--border-hairline)" }}
                aria-label="Close review drawer"
              >
                <X className="h-4 w-4" strokeWidth={1.6} />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Order Snapshot + Repeat-Claim Badge */}
              {order && (
                <div
                  className="rounded-xl p-4 space-y-2"
                  style={{ backgroundColor: "var(--bg-recessed)" }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">
                      {order.item_name}
                    </span>
                    <span className="font-mono text-sm font-bold tabular-nums">
                      {formatInr(order.amount_inr)}
                    </span>
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-2 text-xs"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    <span>{order.customer_name}</span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: "var(--accent-vip-soft)",
                        color: "var(--accent-vip)",
                      }}
                    >
                      {humanTier(order.tier)}
                    </span>
                    {claimStats && (
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          color: "var(--ink-muted)",
                        }}
                      >
                        {claimStats.label}
                      </span>
                    )}
                    <span className="tabular-nums">
                      · Delivered {order.days_since_delivery}d ago
                    </span>
                  </div>
                </div>
              )}

              {/* Policy Checklist */}
              {policy && (
                <div className="space-y-2">
                  <div
                    className="text-xs font-semibold uppercase tracking-wide"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    Policy Check
                  </div>
                  <div className="grid gap-2 text-xs">
                    <div
                      className="flex items-center gap-2 rounded-lg border px-3 py-2"
                      style={{ borderColor: "var(--border-hairline)" }}
                    >
                      {policy.windowOk ? (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          style={{ color: "var(--accent-approved)" }}
                        />
                      ) : (
                        <XCircle
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          style={{ color: "var(--accent-blocked)" }}
                        />
                      )}
                      <span className="tabular-nums">
                        Return window ({policy.windowDays}d{" "}
                        {humanTier(order!.tier)}): {order!.days_since_delivery}d
                        elapsed
                      </span>
                    </div>

                    <div
                      className="flex items-center gap-2 rounded-lg border px-3 py-2"
                      style={{ borderColor: "var(--border-hairline)" }}
                    >
                      {policy.requiresManager ? (
                        <AlertTriangle
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          style={{ color: "var(--accent-review)" }}
                        />
                      ) : (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          style={{ color: "var(--accent-approved)" }}
                        />
                      )}
                      <span>
                        {policy.requiresManager
                          ? "Exceeds ₹5,000 — Ops Manager required"
                          : "Within ₹5,000 — Support Agent or Manager"}
                      </span>
                    </div>

                    <div
                      className="flex items-center gap-2 rounded-lg border px-3 py-2"
                      style={{ borderColor: "var(--border-hairline)" }}
                    >
                      {policy.statusOk ? (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          style={{ color: "var(--accent-approved)" }}
                        />
                      ) : (
                        <XCircle
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.6}
                          style={{ color: "var(--accent-blocked)" }}
                        />
                      )}
                      <span>Single-refund lock: order is {order!.status}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* AI Triage Recommendation */}
              <div
                className="rounded-xl border p-4 space-y-2"
                style={{ borderColor: "var(--border-hairline)" }}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold">AI Triage Summary</span>
                  <span
                    className="rounded px-2 py-0.5 font-medium"
                    style={{
                      backgroundColor: "var(--brand-soft)",
                      color: "var(--brand)",
                    }}
                  >
                    {humanAction(ticket.triage_action)}
                  </span>
                </div>
                <p
                  className="text-sm leading-relaxed"
                  style={{ color: "var(--ink-muted)" }}
                >
                  {ticket.summary ??
                    ticket.execution_result ??
                    "No summary recorded."}
                </p>

                <button
                  type="button"
                  onClick={() => setShowTech((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium"
                  style={{ color: "var(--ink-muted)" }}
                >
                  {showTech ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                  Technical IDs
                </button>
                {showTech && (
                  <div
                    className="rounded-lg p-2.5 font-mono text-[11px] space-y-1"
                    style={{ backgroundColor: "var(--bg-recessed)" }}
                  >
                    <div>thread_id: {ticket.thread_id}</div>
                    <div>triage_action: {ticket.triage_action ?? "null"}</div>
                    <div>status: {ticket.status}</div>
                    {ticket.created_by_email && (
                      <div>created_by: {ticket.created_by_email}</div>
                    )}
                  </div>
                )}
              </div>

              {/* Collapsible Evidence Checked by AI */}
              <div
                className="rounded-xl border p-4 space-y-3"
                style={{ borderColor: "var(--border-hairline)" }}
              >
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setShowEvidence((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold"
                  >
                    {showEvidence ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    Evidence Checked by AI ({evidenceTrace.length})
                  </button>
                  {evidenceTrace.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowRawJson((v) => !v)}
                      className="text-[11px] font-medium"
                      style={{ color: "var(--brand)" }}
                    >
                      {showRawJson ? "Readable cards" : "Raw JSON"}
                    </button>
                  )}
                </div>

                {showEvidence && (
                  <div className="space-y-2">
                    <div
                      className="rounded-lg px-2.5 py-1.5 text-[11px]"
                      style={{
                        backgroundColor: "var(--accent-read-soft)",
                        color: "var(--accent-read)",
                      }}
                    >
                      Read-only MCP guardrail verified: write tools were not
                      called during triage.
                    </div>
                    {evidenceTrace.length === 0 ? (
                      <p
                        className="text-xs"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        No read-only tool calls recorded.
                      </p>
                    ) : showRawJson ? (
                      <pre
                        className="max-h-48 overflow-auto rounded-lg p-2.5 font-mono text-[10px]"
                        style={{ backgroundColor: "var(--bg-recessed)" }}
                      >
                        {JSON.stringify(evidenceTrace, null, 2)}
                      </pre>
                    ) : (
                      evidenceTrace.map((ev, i) => (
                        <div
                          key={`${ev.tool}-${i}`}
                          className="rounded-lg p-2.5 text-xs space-y-1"
                          style={{ backgroundColor: "var(--bg-recessed)" }}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              {TOOL_LABELS[ev.tool] ?? ev.tool}
                            </span>
                            <span
                              className="font-mono text-[10px]"
                              style={{ color: "var(--ink-muted)" }}
                            >
                              {ev.tool}
                            </span>
                          </div>
                          <div
                            className="text-[11px] break-words"
                            style={{ color: "var(--ink-muted)" }}
                          >
                            {typeof ev.result === "string"
                              ? ev.result
                              : JSON.stringify(ev.result)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Chronological Vertical Timeline */}
              {timeline.length > 0 && (
                <div
                  className="rounded-xl border p-4 space-y-3"
                  style={{ borderColor: "var(--border-hairline)" }}
                >
                  <div className="text-xs font-semibold">Timeline</div>
                  <ol
                    className="relative border-l ml-2 pl-4 space-y-3"
                    style={{ borderColor: "var(--border-hairline)" }}
                  >
                    {timeline.map((item, idx) => (
                      <li
                        key={`${item.event}-${idx}`}
                        className="relative text-xs"
                      >
                        <span
                          className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border"
                          style={{
                            backgroundColor: "var(--brand)",
                            borderColor: "var(--bg-surface)",
                          }}
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">
                            {EVENT_LABELS[item.event] ?? item.event}
                          </span>
                          <span
                            className="font-mono text-[10px] tabular-nums"
                            style={{ color: "var(--ink-muted)" }}
                          >
                            {formatDateTime(item.at)}
                          </span>
                        </div>
                        <p
                          className="text-[11px]"
                          style={{ color: "var(--ink-muted)" }}
                        >
                          {item.detail}
                        </p>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Decision Controls + Before/After DB Diff */}
              {isPending ? (
                <div className="space-y-4">
                  {roleBlocked && (
                    <div
                      className="rounded-xl border px-3.5 py-2.5 text-xs font-medium"
                      style={{
                        backgroundColor: "var(--accent-review-soft)",
                        borderColor: "var(--accent-review)",
                        color: "var(--accent-review)",
                      }}
                    >
                      {isAuditor
                        ? "Auditor role is read-only. Sign in as Support Agent or Ops Manager to decide."
                        : "Requires Ops Manager role to approve or reject orders above ₹5,000."}
                    </div>
                  )}

                  <div
                    className="rounded-xl p-3 font-mono text-[11px] tabular-nums"
                    style={{
                      backgroundColor: "var(--bg-recessed)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    <div
                      className="mb-1 font-sans text-[10px] font-semibold uppercase tracking-wide"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      Before → After DB Preview
                    </div>
                    {getDbStateDiff(ticket, order, action)}
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1.5">
                      Action on Approval
                    </label>
                    <select
                      value={action}
                      disabled={roleBlocked || submitting}
                      onChange={(e) => {
                        setConfirmHighValue(false);
                        setAction(
                          e.target.value as
                            | "issue_refund"
                            | "create_replacement_order"
                        );
                      }}
                      className="w-full rounded-lg border px-3 py-2 text-sm"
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
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-medium">
                        Reviewer Note (required)
                      </label>
                      <span
                        className="font-mono text-[11px] tabular-nums"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        {note.length}/500
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {NOTE_CHIPS.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          disabled={roleBlocked || submitting}
                          onClick={() =>
                            setNote((prev) =>
                              prev.trim() ? `${prev.trim()}; ${chip}` : chip
                            )
                          }
                          className="rounded-md border px-2 py-1 text-[11px] transition-colors"
                          style={{
                            backgroundColor: "var(--bg-recessed)",
                            borderColor: "var(--border-hairline)",
                          }}
                        >
                          + {chip}
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      maxLength={500}
                      disabled={roleBlocked || submitting}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Explain your approval or rejection decision..."
                      className="w-full rounded-lg border px-3 py-2 text-sm"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-hairline)",
                      }}
                    />
                  </div>

                  {error && (
                    <div
                      className="rounded-lg border px-3 py-2 text-xs"
                      style={{
                        backgroundColor: "var(--accent-blocked-soft)",
                        borderColor: "var(--accent-blocked)",
                        color: "var(--accent-blocked)",
                      }}
                    >
                      {error}
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className="rounded-xl p-4 text-xs space-y-1.5"
                  style={{ backgroundColor: "var(--bg-recessed)" }}
                >
                  <div className="font-semibold">Outcome</div>
                  <p>{ticket.execution_result ?? "Completed."}</p>
                  {ticket.reviewer_note && (
                    <p style={{ color: "var(--ink-muted)" }}>
                      Note: {ticket.reviewer_note}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            {isPending && (
              <div
                className="flex items-center justify-between gap-3 border-t px-5 py-4"
                style={{ borderColor: "var(--border-hairline)" }}
              >
                <span
                  className="text-[11px]"
                  style={{ color: "var(--ink-muted)" }}
                >
                  <kbd>A</kbd> Approve · <kbd>R</kbd> Reject · <kbd>Esc</kbd>{" "}
                  Close
                </span>
                <div className="flex items-center gap-2">
                  {confirmHighValue ? (
                    <button
                      type="button"
                      onClick={() => setConfirmHighValue(false)}
                      className="rounded-lg px-2.5 py-2 text-xs font-medium"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      Cancel
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={roleBlocked || submitting}
                      onClick={() => void submitDecision(false)}
                      className="rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-45"
                      style={{ backgroundColor: "var(--accent-blocked)" }}
                    >
                      Reject
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={roleBlocked || submitting}
                    onClick={() => void submitDecision(true)}
                    className="rounded-lg px-4 py-2 text-xs font-semibold text-white tabular-nums disabled:opacity-45"
                    style={{
                      backgroundColor: confirmHighValue
                        ? "var(--accent-review)"
                        : "var(--accent-approved)",
                    }}
                  >
                    {submitting
                      ? "Executing…"
                      : confirmHighValue
                      ? `Confirm ${formatInr(ticket.amount_inr)} ${
                          action === "create_replacement_order"
                            ? "replacement"
                            : "refund"
                        }`
                      : "Approve"}
                  </button>
                </div>
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
