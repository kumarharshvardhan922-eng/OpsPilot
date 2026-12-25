"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  Ban,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Columns3,
  FileText,
  Hourglass,
  Inbox,
  LayoutGrid,
  RefreshCw,
  Send,
} from "lucide-react";
import type { AuditLog, Order, Ticket, User } from "@/lib/types";
import {
  formatInr,
  humanAction,
  humanTicketStatus,
  humanTier,
} from "@/lib/format";
import {
  getCheckpointAge,
  getCustomerClaimStats,
  getDbStateDiff,
  getExposureBreakdown,
  getIntegrityCheck,
} from "@/lib/insights";
import SystemLabHero from "@/components/SystemLabHero";
import SplitInboxView from "@/components/views/SplitInboxView";
import { AuditTrailView } from "@/components/views/DataViews";
import type { NavView } from "@/components/AppShell";

const QUICK_CHIPS = [
  {
    id: "#4821 · Keyboard",
    meta: "₹3,200 · 3d",
    message: "Order #4821 mechanical keyboard arrived damaged. Can I get a refund?",
  },
  {
    id: "#4822 · Dock",
    meta: "₹1,800 · 12d",
    message: "I want a refund for order #4822.",
  },
  {
    id: "#4823 · Headphones",
    meta: "₹4,500 · VIP · 10d",
    message: "My VIP order #4823 headphones stopped working. Please refund.",
  },
  {
    id: "#4824 · 4K Monitor",
    meta: "₹18,500 · 2d",
    message: "My order #4824 4K monitor arrived cracked. Refund it please.",
  },
  {
    id: "#9999 · Missing order",
    meta: "",
    message: "Please refund my order #9999.",
  },
];

interface OverviewViewProps {
  user: User;
  tickets: Ticket[];
  orders: Order[];
  auditLogs: AuditLog[];
  pendingTickets: Ticket[];
  initialLoading: boolean;
  focusQueue: boolean;
  techIds: boolean;
  submittingTicket: boolean;
  submitError: string | null;
  submitCallout: Ticket | null;
  onSubmitTicket: (message: string, idempotencyKey?: string) => Promise<void>;
  onOpenDecision: (ticket: Ticket) => void;
  onDecisionSuccess: () => Promise<void>;
  onSelectView: (view: NavView) => void;
  onJumpToPolicyCube: (orderId: number) => void;
}

export function SubmitTicketPanel({
  user,
  submittingTicket,
  submitError,
  submitCallout,
  onSubmitTicket,
  onOpenDecision,
}: {
  user: User;
  submittingTicket: boolean;
  submitError: string | null;
  submitCallout: Ticket | null;
  onSubmitTicket: (message: string, idempotencyKey?: string) => Promise<void>;
  onOpenDecision: (ticket: Ticket) => void;
}) {
  const [message, setMessage] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  const isAuditor = user.role === "auditor";
  const canSubmit = !isAuditor && !submittingTicket && message.trim().length >= 3;

  function rotateKey() {
    setIdempotencyKey(
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    await onSubmitTicket(message.trim(), idempotencyKey);
    setMessage("");
    rotateKey();
  }

  return (
    <section
      className="flex h-full flex-col justify-between rounded-[16px] border p-5 space-y-4"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
        boxShadow: "var(--shadow-card)",
      }}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5">
          <FileText
            className="mt-0.5 h-5 w-5 shrink-0"
            strokeWidth={1.6}
            style={{ color: "var(--accent-read)" }}
          />
          <div>
            <h2 className="text-base font-semibold leading-tight">
              Submit Customer Ticket
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--ink-muted)" }}>
              AI investigates read-only and pauses for human review when needed.
            </p>
          </div>
        </div>

        {isAuditor ? (
          <div
            className="rounded-xl border p-4 text-xs"
            style={{
              backgroundColor: "var(--bg-recessed)",
              borderColor: "var(--border-hairline)",
              color: "var(--ink-muted)",
            }}
          >
            Read-only auditor role — ticket submission is disabled.
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="text-xs font-medium">Example orders</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {QUICK_CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    disabled={submittingTicket}
                    onClick={() => {
                      setMessage(chip.message);
                      rotateKey();
                    }}
                    className="rounded-[12px] border px-3 py-2 text-left transition-colors hover:opacity-85 disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--bg-recessed)",
                      borderColor: "var(--border-hairline)",
                    }}
                  >
                    <div className="text-xs font-semibold leading-tight">
                      {chip.id}
                    </div>
                    {chip.meta && (
                      <div
                        className="mt-0.5 font-mono text-[10.5px] tabular-nums"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        {chip.meta}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">
                  Request details
                </label>
                <textarea
                  rows={4}
                  disabled={submittingTicket}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    rotateKey();
                  }}
                  placeholder="Describe the customer's refund or replacement request..."
                  className="min-h-[110px] w-full rounded-[10px] border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-hairline)",
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: canSubmit ? "var(--brand)" : "#DCE4EC",
                    color: canSubmit ? "var(--brand-ink)" : "#64748B",
                  }}
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={1.6} />
                  {submittingTicket ? "Triaging read-only…" : "Submit Ticket"}
                </button>
                <span
                  className="text-xs"
                  style={{ color: "var(--ink-muted)" }}
                >
                  {submittingTicket
                    ? "Reading policy → Checking order → Routing"
                    : "Enter request details to submit."}
                </span>
              </div>
            </form>
          </>
        )}

        {submitError && (
          <div
            className="rounded-xl border px-3 py-2 text-xs"
            style={{
              backgroundColor: "var(--accent-blocked-soft)",
              borderColor: "var(--accent-blocked)",
              color: "var(--accent-blocked)",
            }}
          >
            {submitError}
          </div>
        )}

        {submitCallout && (
          <div
            className="rounded-xl p-3 text-xs space-y-1.5"
            style={{ backgroundColor: "var(--bg-recessed)" }}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold tabular-nums">
                {submitCallout.order_id
                  ? `Order #${submitCallout.order_id}`
                  : "Triage Result"}
              </span>
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: "var(--brand-soft)",
                  color: "var(--brand)",
                }}
              >
                {humanTicketStatus(submitCallout.status)}
              </span>
            </div>
            <p style={{ color: "var(--ink-muted)" }}>
              {submitCallout.summary ?? submitCallout.execution_result}
            </p>
            {submitCallout.status === "pending_approval" && (
              <button
                type="button"
                onClick={() => onOpenDecision(submitCallout)}
                className="inline-flex items-center gap-1 font-semibold"
                style={{ color: "var(--accent-read)" }}
              >
                Review &amp; Decide <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export default function OverviewView({
  user,
  tickets,
  orders,
  auditLogs,
  pendingTickets,
  initialLoading,
  focusQueue,
  techIds,
  submittingTicket,
  submitError,
  submitCallout,
  onSubmitTicket,
  onOpenDecision,
  onDecisionSuccess,
  onSelectView,
  onJumpToPolicyCube,
}: OverviewViewProps) {
  const [showPipeline, setShowPipeline] = useState(false);
  const [inboxLayout, setInboxLayout] = useState<"cards" | "split">("cards");

  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const saved = window.localStorage.getItem("opspilot-inbox-layout");
        if (saved === "split") setInboxLayout("split");
      } catch {}
    }, 0);
    return () => clearTimeout(id);
  }, []);

  function toggleInboxLayout(next: "cards" | "split") {
    setInboxLayout(next);
    try {
      window.localStorage.setItem("opspilot-inbox-layout", next);
    } catch {}
  }

  const exposure = getExposureBreakdown(pendingTickets);
  const integrity = getIntegrityCheck(orders, auditLogs);
  const refundedOrders = orders.filter((o) => o.status === "refunded");
  const refundedSum = refundedOrders.reduce((acc, o) => acc + o.amount_inr, 0);
  const deniedCount = tickets.filter((t) => t.status === "denied").length;

  const resolvedDurations = tickets
    .filter(
      (t) =>
        (t.status === "approved" || t.status === "rejected") &&
        t.created_at &&
        t.updated_at &&
        new Date(t.updated_at).getTime() > new Date(t.created_at).getTime()
    )
    .map(
      (t) =>
        (new Date(t.updated_at!).getTime() - new Date(t.created_at!).getTime()) /
        1000
    );

  const avgReviewDisplay =
    resolvedDurations.length === 0
      ? "—"
      : `${Math.round(
          resolvedDurations.reduce((a, b) => a + b, 0) / resolvedDurations.length
        )}s`;

  const agentEligible = pendingTickets.filter(
    (t) =>
      (t.amount_inr ?? 0) <= 5000 && t.triage_action !== "escalate_to_manager"
  );
  const managerOnly = pendingTickets.filter(
    (t) =>
      (t.amount_inr ?? 0) > 5000 || t.triage_action === "escalate_to_manager"
  );

  const primaryQueue =
    user.role === "support_agent"
      ? agentEligible
      : [...pendingTickets].sort(
          (a, b) => (b.amount_inr ?? 0) - (a.amount_inr ?? 0)
        );

  function renderApprovalCard(ticket: Ticket) {
    const linkedOrder = orders.find((o) => o.id === ticket.order_id) ?? null;
    const age = getCheckpointAge(ticket.created_at);
    const claimStats = linkedOrder
      ? getCustomerClaimStats(linkedOrder.email, orders, tickets)
      : null;
    const diffAction =
      ticket.triage_action === "create_replacement_order"
        ? "create_replacement_order"
        : "issue_refund";

    return (
      <div
        key={ticket.thread_id}
        className="rounded-[12px] border p-4 space-y-2.5"
        style={{
          backgroundColor: "var(--bg-recessed)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold tabular-nums">
              Order #{ticket.order_id ?? "—"}
            </span>
            <span
              className="font-mono font-bold tabular-nums"
              style={{ color: "var(--accent-review)" }}
            >
              {formatInr(ticket.amount_inr)}
            </span>
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: "var(--accent-read-soft)",
                color: "var(--accent-read)",
              }}
            >
              {humanAction(ticket.triage_action)}
            </span>
            {linkedOrder && (
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: "var(--accent-vip-soft)",
                  color: "var(--accent-vip)",
                }}
              >
                {humanTier(linkedOrder.tier)}
              </span>
            )}
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums"
              style={{
                backgroundColor:
                  age.severity === "overdue"
                    ? "var(--accent-blocked-soft)"
                    : "var(--bg-surface)",
                color:
                  age.severity === "overdue"
                    ? "var(--accent-blocked)"
                    : "var(--ink-muted)",
              }}
            >
              {age.label}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenDecision(ticket)}
            className="rounded-[10px] px-3.5 py-1.5 text-xs font-semibold shrink-0"
            style={{
              backgroundColor: "var(--brand)",
              color: "var(--brand-ink)",
            }}
          >
            Review &amp; Decide
          </button>
        </div>

        <p className="text-xs line-clamp-2" style={{ color: "var(--ink-muted)" }}>
          {ticket.summary}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span
            className="font-mono tabular-nums"
            style={{ color: "var(--ink-muted)" }}
          >
            {getDbStateDiff(ticket, linkedOrder, diffAction)}
          </span>
          {linkedOrder && claimStats && (
            <span style={{ color: "var(--ink-muted)" }}>
              {linkedOrder.customer_name} · {claimStats.label}
              {techIds ? ` · ${ticket.thread_id}` : ""}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <h2 className="text-[28px] font-bold tracking-tight leading-tight">
          Overview
        </h2>
        <p className="mt-1 text-sm" style={{ color: "var(--ink-muted)" }}>
          {user.role === "auditor"
            ? "Monitor verified mutations, refunds, and policy enforcement."
            : "Monitor approvals, refunds, and support activity."}
        </p>
      </div>

      {/* Row 1: 4 Equal KPI Cards */}
      {!focusQueue && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: "Pending Approvals",
              value: String(pendingTickets.length),
              sub: `${formatInr(exposure.totalInr)} waiting`,
              icon: Hourglass,
              iconColor: "var(--accent-review)",
              iconBg: "var(--accent-review-soft)",
            },
            {
              label: "Total Refunded",
              value: formatInr(refundedSum),
              sub: `${refundedOrders.length} orders`,
              icon: RefreshCw,
              iconColor: "var(--accent-approved)",
              iconBg: "var(--accent-approved-soft)",
            },
            {
              label: "Auto-Denied",
              value: String(deniedCount),
              sub: "Policy window enforced",
              icon: Ban,
              iconColor: "var(--accent-blocked)",
              iconBg: "var(--accent-blocked-soft)",
            },
            {
              label: "Avg. Review Time",
              value: avgReviewDisplay,
              sub:
                resolvedDurations.length === 0
                  ? "No resolved tickets yet"
                  : `Across ${resolvedDurations.length} resolved`,
              icon: Clock,
              iconColor: "var(--accent-vip)",
              iconBg: "var(--accent-vip-soft)",
            },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="rounded-[16px] border p-5 space-y-3"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-hairline)",
                  boxShadow: "var(--shadow-card)",
                }}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className="flex h-8 w-8 items-center justify-center rounded-[10px]"
                    style={{ backgroundColor: kpi.iconBg, color: kpi.iconColor }}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.6} />
                  </div>
                  <span
                    className="text-xs font-medium"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    {kpi.label}
                  </span>
                </div>
                <div>
                  <div className="font-mono text-2xl font-bold tabular-nums tracking-tight">
                    {initialLoading ? "…" : kpi.value}
                  </div>
                  <div
                    className="mt-0.5 text-[11px] tabular-nums"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    {kpi.sub}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Auditor Integrity Lead */}
      {user.role === "auditor" ? (
        <div className="space-y-6">
          <div
            className="rounded-[16px] border p-5 flex flex-wrap items-center justify-between gap-4"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-hairline)",
              boxShadow: "var(--shadow-card)",
            }}
          >
            <div>
              <h3 className="text-sm font-semibold">Live Integrity Check</h3>
              <p className="text-xs" style={{ color: "var(--ink-muted)" }}>
                Compares mutated orders in PostgreSQL against immutable{" "}
                <code>audit_logs</code> commits.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs tabular-nums">
              <span>
                Orders mutated:{" "}
                <strong className="font-mono">{integrity.mutatedOrders}</strong>
              </span>
              <span>
                Audit commits:{" "}
                <strong className="font-mono">{integrity.auditCommits}</strong>
              </span>
              <span
                className="rounded-full px-2.5 py-0.5 font-semibold"
                style={{
                  backgroundColor: integrity.balanced
                    ? "var(--accent-approved-soft)"
                    : "var(--accent-blocked-soft)",
                  color: integrity.balanced
                    ? "var(--accent-approved)"
                    : "var(--accent-blocked)",
                }}
              >
                {integrity.balanced ? "Verified 1:1" : "Mismatch"}
              </span>
            </div>
          </div>
          <AuditTrailView
            auditLogs={auditLogs}
            user={user}
            onSelectView={onSelectView}
          />
        </div>
      ) : (
        /* Row 2: Main Split Grid */
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
          {/* Left Card: Approval queue */}
          <section
            className="lg:col-span-7 flex flex-col rounded-[16px] border p-5 space-y-4"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-hairline)",
              boxShadow: "var(--shadow-card)",
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold leading-tight">
                  Approval queue
                </h3>
                <p className="mt-0.5 text-xs" style={{ color: "var(--ink-muted)" }}>
                  {user.role === "ops_manager"
                    ? "Escalations and pending human decisions"
                    : "Your approvals for orders up to ₹5,000"}
                </p>
              </div>

              <div
                className="hidden lg:inline-flex rounded-[10px] border p-0.5 text-xs"
                style={{
                  backgroundColor: "var(--bg-recessed)",
                  borderColor: "var(--border-hairline)",
                }}
              >
                <button
                  type="button"
                  onClick={() => toggleInboxLayout("cards")}
                  className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 font-medium"
                  style={{
                    backgroundColor:
                      inboxLayout === "cards"
                        ? "var(--bg-surface)"
                        : "transparent",
                    boxShadow:
                      inboxLayout === "cards"
                        ? "0 1px 2px rgba(15,26,38,0.06)"
                        : "none",
                  }}
                >
                  <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.6} />
                  Cards
                </button>
                <button
                  type="button"
                  onClick={() => toggleInboxLayout("split")}
                  className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 font-medium"
                  style={{
                    backgroundColor:
                      inboxLayout === "split"
                        ? "var(--bg-surface)"
                        : "transparent",
                    boxShadow:
                      inboxLayout === "split"
                        ? "0 1px 2px rgba(15,26,38,0.06)"
                        : "none",
                  }}
                >
                  <Columns3 className="h-3.5 w-3.5" strokeWidth={1.6} />
                  Split Inbox
                </button>
              </div>
            </div>

            {pendingTickets.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] tabular-nums">
                  <span style={{ color: "var(--accent-read)" }}>
                    ≤ ₹5,000: {formatInr(exposure.agentInr)} ({exposure.agentCount})
                  </span>
                  <span style={{ color: "var(--accent-review)" }}>
                    &gt; ₹5,000: {formatInr(exposure.managerInr)} ({exposure.managerCount})
                  </span>
                </div>
                <div
                  className="flex h-1.5 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: "var(--bg-recessed)" }}
                >
                  <div
                    style={{
                      width: `${
                        exposure.totalInr > 0
                          ? (exposure.agentInr / exposure.totalInr) * 100
                          : 0
                      }%`,
                      backgroundColor: "var(--accent-read)",
                    }}
                  />
                  <div
                    style={{
                      width: `${
                        exposure.totalInr > 0
                          ? (exposure.managerInr / exposure.totalInr) * 100
                          : 0
                      }%`,
                      backgroundColor: "var(--accent-review)",
                    }}
                  />
                </div>
              </div>
            )}

            {initialLoading ? (
              <div className="flex-1 min-h-[320px] animate-pulse rounded-[14px]" style={{ backgroundColor: "var(--bg-recessed)" }} />
            ) : inboxLayout === "split" ? (
              <SplitInboxView
                pendingTickets={pendingTickets}
                orders={orders}
                allTickets={tickets}
                user={user}
                onDecisionSuccess={onDecisionSuccess}
              />
            ) : primaryQueue.length === 0 && managerOnly.length === 0 ? (
              <div
                className="flex-1 min-h-[320px] rounded-[14px] border flex flex-col items-center justify-center text-center p-6"
                style={{
                  backgroundColor: "var(--bg-recessed)",
                  borderColor: "var(--border-hairline)",
                }}
              >
                <div
                  className="mb-3 flex h-14 w-14 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: "var(--accent-approved-soft)",
                    color: "var(--accent-approved)",
                  }}
                >
                  <Inbox className="h-6 w-6" strokeWidth={1.6} />
                </div>
                <div className="text-base font-semibold">
                  You’re all caught up
                </div>
                <p
                  className="mt-1 text-xs"
                  style={{ color: "var(--ink-muted)" }}
                >
                  There are no orders waiting in your approval queue.
                </p>
                <div
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium tabular-nums"
                  style={{
                    backgroundColor: "var(--accent-approved-soft)",
                    color: "var(--accent-approved)",
                  }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                  0 pending approvals
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {primaryQueue.map(renderApprovalCard)}
                {user.role === "support_agent" && managerOnly.length > 0 && (
                  <div
                    className="pt-3 border-t space-y-2"
                    style={{ borderColor: "var(--border-hairline)" }}
                  >
                    <div
                      className="text-xs font-semibold"
                      style={{ color: "var(--accent-review)" }}
                    >
                      Awaiting Manager Sign-off (&gt; ₹5,000)
                    </div>
                    {managerOnly.map(renderApprovalCard)}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Right Card: Submit Customer Ticket */}
          <div className="lg:col-span-5">
            <SubmitTicketPanel
              user={user}
              submittingTicket={submittingTicket}
              submitError={submitError}
              submitCallout={submitCallout}
              onSubmitTicket={onSubmitTicket}
              onOpenDecision={onOpenDecision}
            />
          </div>
        </div>
      )}

      {/* Row 3: Dark Bottom Anchor Strip */}
      {!focusQueue && (
        <div
          className="rounded-[16px] border px-5 py-4 space-y-4"
          style={{
            backgroundColor: "var(--shell-dark)",
            borderColor: "var(--shell-dark-border)",
            color: "var(--shell-text)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: "var(--shell-dark-active)",
                  borderColor: "var(--shell-brand-mint)",
                  color: "var(--shell-brand-mint)",
                }}
              >
                <Box className="h-5 w-5" strokeWidth={1.6} />
              </div>
              <div>
                <div className="text-sm font-semibold">
                  Interactive Pipeline &amp; 3D System Lab
                </div>
                <div
                  className="text-xs"
                  style={{ color: "var(--shell-muted)" }}
                >
                  Explore the operations pipeline in 3D.
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => onSelectView("lab")}
                className="font-semibold"
                style={{ color: "var(--shell-brand-mint)" }}
              >
                Open Full Lab →
              </button>
              <button
                type="button"
                onClick={() => setShowPipeline((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-medium"
                style={{
                  backgroundColor: "var(--shell-dark-surface)",
                  borderColor: "var(--shell-dark-border)",
                  color: "var(--shell-text)",
                }}
              >
                {showPipeline ? (
                  <>
                    Collapse Pipeline <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    Expand 3D Pipeline <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>

          <AnimatePresence>
            {showPipeline && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <SystemLabHero
                  orders={orders}
                  pendingTickets={pendingTickets}
                  focusedOrderId={null}
                  compact
                  onSelectOrder={(o) => onJumpToPolicyCube(o.id)}
                  onSelectTicket={onOpenDecision}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
