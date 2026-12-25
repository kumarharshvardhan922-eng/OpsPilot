"use client";

import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Box, Download } from "lucide-react";
import type { AuditLog, Order, Ticket, TicketStatus, User } from "@/lib/types";
import {
  evaluateOrderPolicy,
  exportToCsv,
  formatDateTime,
  formatInr,
  humanAction,
  humanOrderStatus,
  humanTicketStatus,
  humanTier,
} from "@/lib/format";
import type { NavView } from "@/components/AppShell";

const TICKET_FILTERS: Array<"all" | TicketStatus> = [
  "all",
  "pending_approval",
  "approved",
  "rejected",
  "denied",
  "needs_info",
  "failed",
];

function badgeStyle(status: string): { bg: string; fg: string } {
  switch (status) {
    case "pending_approval":
      return { bg: "var(--op-amber-soft)", fg: "var(--op-amber)" };
    case "approved":
    case "refunded":
    case "replacement_created":
      return { bg: "var(--op-sage-soft)", fg: "var(--op-sage)" };
    case "rejected":
    case "denied":
    case "failed":
      return { bg: "var(--op-rose-soft)", fg: "var(--op-rose)" };
    case "needs_info":
      return { bg: "var(--op-indigo-soft)", fg: "var(--op-indigo)" };
    default:
      return { bg: "var(--op-subtle)", fg: "var(--op-muted)" };
  }
}

export function TicketsView({
  tickets,
  user,
  techIds,
  searchQuery,
  initialFilter = "all",
  onOpenDecision,
}: {
  tickets: Ticket[];
  user: User;
  techIds: boolean;
  searchQuery: string;
  initialFilter?: "all" | TicketStatus;
  onOpenDecision: (ticket: Ticket) => void;
}) {
  const [filter, setFilter] = useState<"all" | TicketStatus>(initialFilter);
  const canExport = user.role === "ops_manager" || user.role === "auditor";

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      if (filter !== "all" && t.status !== filter) return false;
      if (!q) return true;
      return (
        t.thread_id.toLowerCase().includes(q) ||
        String(t.order_id ?? "").includes(q) ||
        (t.summary ?? "").toLowerCase().includes(q) ||
        (t.reviewer_note ?? "").toLowerCase().includes(q)
      );
    });
  }, [tickets, filter, searchQuery]);

  return (
    <div
      className="rounded-2xl border p-5 space-y-4"
      style={{
        backgroundColor: "var(--op-surface)",
        borderColor: "var(--op-border)",
        boxShadow: "var(--op-shadow)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {TICKET_FILTERS.map((st) => {
            const active = filter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className="relative rounded-lg border px-2.5 py-1 text-xs font-medium"
                style={{
                  borderColor: active ? "var(--op-teal)" : "var(--op-border)",
                  color: active ? "var(--op-teal)" : "var(--op-muted)",
                  backgroundColor: active
                    ? "var(--op-teal-soft)"
                    : "var(--op-subtle)",
                }}
              >
                {active && (
                  <motion.span
                    layoutId="tickets-filter-pill"
                    className="sr-only"
                  />
                )}
                {st === "all" ? "All" : humanTicketStatus(st)}
              </button>
            );
          })}
        </div>

        {canExport && (
          <button
            type="button"
            onClick={() =>
              exportToCsv(
                "opspilot-tickets.csv",
                [
                  "Thread ID",
                  "Order ID",
                  "Action",
                  "Amount INR",
                  "Status",
                  "Reviewer Note",
                  "Execution Result",
                  "Updated At",
                ],
                filtered.map((t) => [
                  t.thread_id,
                  t.order_id ?? "",
                  t.triage_action ?? "",
                  t.amount_inr ?? "",
                  t.status,
                  t.reviewer_note ?? "",
                  t.execution_result ?? t.summary ?? "",
                  t.updated_at ?? "",
                ])
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: "var(--op-subtle)",
              borderColor: "var(--op-border)",
            }}
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead
            className="border-b"
            style={{ borderColor: "var(--op-border)", color: "var(--op-muted)" }}
          >
            <tr>
              {techIds && <th className="py-2 pr-3">Thread ID</th>}
              <th className="py-2 pr-3">Order</th>
              <th className="py-2 pr-3">Recommendation</th>
              <th className="py-2 pr-3">Amount</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Summary / Outcome</th>
              <th className="py-2">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--op-border)" }}>
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={techIds ? 7 : 6}
                  className="py-8 text-center"
                  style={{ color: "var(--op-muted)" }}
                >
                  No tickets match the current filter.
                </td>
              </tr>
            ) : (
              filtered.map((t) => {
                const st = badgeStyle(t.status);
                return (
                  <tr
                    key={t.thread_id}
                    onClick={() => onOpenDecision(t)}
                    className="cursor-pointer hover:opacity-85"
                  >
                    {techIds && (
                      <td className="py-3 pr-3 font-mono">{t.thread_id}</td>
                    )}
                    <td className="py-3 pr-3 font-semibold">
                      #{t.order_id ?? "—"}
                    </td>
                    <td className="py-3 pr-3">
                      {humanAction(t.triage_action)}
                    </td>
                    <td className="py-3 pr-3 tabular-nums font-medium">
                      {formatInr(t.amount_inr)}
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                        style={{ backgroundColor: st.bg, color: st.fg }}
                      >
                        {humanTicketStatus(t.status)}
                      </span>
                    </td>
                    <td
                      className="py-3 pr-3 max-w-md"
                      style={{ color: "var(--op-muted)" }}
                    >
                      {t.execution_result ?? t.summary ?? "—"}
                    </td>
                    <td
                      className="py-3 whitespace-nowrap tabular-nums"
                      style={{ color: "var(--op-muted)" }}
                    >
                      {formatDateTime(t.updated_at)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function OrdersView({
  orders,
  searchQuery,
  onInspectInCube,
}: {
  orders: Order[];
  searchQuery: string;
  onInspectInCube: (orderId: number) => void;
}) {
  const [sortBy, setSortBy] = useState<"id" | "amount" | "age">("id");

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = orders.filter((o) => {
      if (!q) return true;
      return (
        String(o.id).includes(q) ||
        o.item_name.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.email.toLowerCase().includes(q)
      );
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === "amount") return b.amount_inr - a.amount_inr;
      if (sortBy === "age") return b.days_since_delivery - a.days_since_delivery;
      return a.id - b.id;
    });
  }, [orders, searchQuery, sortBy]);

  return (
    <div
      className="rounded-2xl border p-5 space-y-4"
      style={{
        backgroundColor: "var(--op-surface)",
        borderColor: "var(--op-border)",
        boxShadow: "var(--op-shadow)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs" style={{ color: "var(--op-muted)" }}>
          Showing {rows.length} live orders from PostgreSQL 18
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          <span style={{ color: "var(--op-muted)" }}>Sort:</span>
          {(
            [
              { id: "id", label: "Order ID" },
              { id: "amount", label: "Highest ₹" },
              { id: "age", label: "Oldest" },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSortBy(s.id)}
              className="rounded-lg border px-2.5 py-1"
              style={{
                borderColor:
                  sortBy === s.id ? "var(--op-teal)" : "var(--op-border)",
                backgroundColor:
                  sortBy === s.id ? "var(--op-teal-soft)" : "var(--op-subtle)",
                color: sortBy === s.id ? "var(--op-teal)" : "var(--op-ink)",
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead
            className="border-b"
            style={{ borderColor: "var(--op-border)", color: "var(--op-muted)" }}
          >
            <tr>
              <th className="py-2 pr-3">Order / Item</th>
              <th className="py-2 pr-3">Customer</th>
              <th className="py-2 pr-3">Tier</th>
              <th className="py-2 pr-3">Amount (₹)</th>
              <th className="py-2 pr-3">Delivered</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2">3D Lab</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--op-border)" }}>
            {rows.map((o) => {
              const st = badgeStyle(o.status);
              return (
                <tr key={o.id}>
                  <td className="py-3 pr-3">
                    <div className="font-semibold">#{o.id}</div>
                    <div style={{ color: "var(--op-muted)" }}>{o.item_name}</div>
                  </td>
                  <td className="py-3 pr-3">
                    <div>{o.customer_name}</div>
                    <div
                      className="text-[11px]"
                      style={{ color: "var(--op-muted)" }}
                    >
                      {o.email}
                    </div>
                  </td>
                  <td className="py-3 pr-3">
                    <span
                      className="rounded px-2 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor:
                          o.tier === "vip"
                            ? "var(--op-indigo-soft)"
                            : "var(--op-subtle)",
                        color:
                          o.tier === "vip"
                            ? "var(--op-indigo)"
                            : "var(--op-muted)",
                      }}
                    >
                      {humanTier(o.tier)}
                    </span>
                  </td>
                  <td className="py-3 pr-3 font-semibold tabular-nums">
                    {formatInr(o.amount_inr)}
                  </td>
                  <td
                    className="py-3 pr-3 tabular-nums"
                    style={{ color: "var(--op-muted)" }}
                  >
                    {o.days_since_delivery}d ago
                  </td>
                  <td className="py-3 pr-3">
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                      style={{ backgroundColor: st.bg, color: st.fg }}
                    >
                      {humanOrderStatus(o.status)}
                    </span>
                  </td>
                  <td className="py-3">
                    <button
                      type="button"
                      onClick={() => onInspectInCube(o.id)}
                      className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--op-subtle)",
                        borderColor: "var(--op-border)",
                      }}
                    >
                      <Box className="h-3 w-3" />
                      Inspect in Policy Cube
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AuditTrailView({
  auditLogs,
  user,
  onSelectView,
}: {
  auditLogs: AuditLog[];
  user: User;
  onSelectView: (view: NavView) => void;
}) {
  const canExport = user.role === "ops_manager" || user.role === "auditor";

  return (
    <div
      className="rounded-2xl border p-5 space-y-4"
      style={{
        backgroundColor: "var(--op-surface)",
        borderColor: "var(--op-border)",
        boxShadow: "var(--op-shadow)",
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold">
            Verified Database Mutations
          </h2>
          <p className="text-xs" style={{ color: "var(--op-muted)" }}>
            Immutable record of committed database updates (
            <code>issue_refund</code> / <code>create_replacement_order</code>)
            written inside PostgreSQL <code>FOR UPDATE</code> transactions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectView("tickets")}
            className="rounded-lg border px-2.5 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: "var(--op-subtle)",
              borderColor: "var(--op-border)",
              color: "var(--op-teal)",
            }}
          >
            Looking for AI denials? View Tickets →
          </button>
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  "opspilot-audit-trail.csv",
                  ["Audit ID", "Order ID", "Actor", "Action", "Details", "Created At"],
                  auditLogs.map((l) => [
                    l.id,
                    l.order_id,
                    l.actor,
                    l.action,
                    l.details,
                    l.created_at,
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: "var(--op-subtle)",
                borderColor: "var(--op-border)",
              }}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          )}
        </div>
      </div>

      {auditLogs.length === 0 ? (
        <div
          className="rounded-xl border border-dashed p-8 text-center text-xs"
          style={{
            borderColor: "var(--op-border)",
            color: "var(--op-muted)",
          }}
        >
          No committed database mutations yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {auditLogs.map((log) => (
            <div
              key={log.id}
              className="rounded-xl border p-3.5 text-xs space-y-1"
              style={{
                backgroundColor: "var(--op-subtle)",
                borderColor: "var(--op-border)",
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">Order #{log.order_id}</span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--op-sage-soft)",
                      color: "var(--op-sage)",
                    }}
                  >
                    {humanAction(log.action)}
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                    style={{
                      backgroundColor: "var(--op-indigo-soft)",
                      color: "var(--op-indigo)",
                    }}
                  >
                    {log.actor}
                  </span>
                </div>
                <span
                  className="tabular-nums"
                  style={{ color: "var(--op-muted)" }}
                >
                  {formatDateTime(log.created_at)}
                </span>
              </div>
              <p style={{ color: "var(--op-muted)" }}>{log.details}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PolicyRulesView() {
  const [amount, setAmount] = useState(6500);
  const [days, setDays] = useState(5);
  const [tier, setTier] = useState<"standard" | "vip">("standard");
  const [status, setStatus] = useState<"delivered" | "refunded">("delivered");

  const sim = evaluateOrderPolicy({
    amount_inr: amount,
    days_since_delivery: days,
    tier,
    status,
  });

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="lg:col-span-6 space-y-3">
        {[
          {
            title: "1. Standard Return Window",
            desc: "Standard customers are eligible for refunds or replacements within 7 days of delivery.",
          },
          {
            title: "2. VIP Return Window",
            desc: "VIP customers receive an extended 14-day return window from delivery.",
          },
          {
            title: "3. Manager Escalation Ceiling",
            desc: "Orders above ₹5,000 require an Ops Manager role to approve or reject.",
          },
          {
            title: "4. Single-Refund Lock",
            desc: "Already refunded or replaced orders are locked inside PostgreSQL FOR UPDATE transactions.",
          },
        ].map((r) => (
          <div
            key={r.title}
            className="rounded-2xl border p-4 space-y-1"
            style={{
              backgroundColor: "var(--op-surface)",
              borderColor: "var(--op-border)",
              boxShadow: "var(--op-shadow)",
            }}
          >
            <div className="text-sm font-semibold">{r.title}</div>
            <p className="text-xs" style={{ color: "var(--op-muted)" }}>
              {r.desc}
            </p>
          </div>
        ))}
      </div>

      {/* Interactive Simulator */}
      <div
        className="lg:col-span-6 rounded-2xl border p-5 space-y-5"
        style={{
          backgroundColor: "var(--op-surface)",
          borderColor: "var(--op-border)",
          boxShadow: "var(--op-shadow)",
        }}
      >
        <div>
          <h2 className="text-sm font-semibold">
            What Would OpsPilot Do? Simulator
          </h2>
          <p className="text-xs" style={{ color: "var(--op-muted)" }}>
            Test policy thresholds interactively without creating a ticket.
          </p>
        </div>

        <div className="space-y-4 text-xs">
          <div>
            <div className="flex justify-between font-medium mb-1">
              <span>Order Amount</span>
              <span className="tabular-nums font-semibold">
                {formatInr(amount)}
              </span>
            </div>
            <input
              type="range"
              min={500}
              max={25000}
              step={500}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="w-full accent-teal-700"
            />
          </div>

          <div>
            <div className="flex justify-between font-medium mb-1">
              <span>Days Since Delivery</span>
              <span className="tabular-nums font-semibold">{days} days</span>
            </div>
            <input
              type="range"
              min={0}
              max={20}
              step={1}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="w-full accent-teal-700"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="block font-medium mb-1">Customer Tier</span>
              <div className="flex gap-1.5">
                {(["standard", "vip"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTier(t)}
                    className="flex-1 rounded-lg border py-1.5 font-medium"
                    style={{
                      backgroundColor:
                        tier === t ? "var(--op-teal-soft)" : "var(--op-subtle)",
                      borderColor:
                        tier === t ? "var(--op-teal)" : "var(--op-border)",
                      color: tier === t ? "var(--op-teal)" : "var(--op-ink)",
                    }}
                  >
                    {humanTier(t)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block font-medium mb-1">Order Status</span>
              <div className="flex gap-1.5">
                {(["delivered", "refunded"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatus(s)}
                    className="flex-1 rounded-lg border py-1.5 font-medium"
                    style={{
                      backgroundColor:
                        status === s
                          ? "var(--op-teal-soft)"
                          : "var(--op-subtle)",
                      borderColor:
                        status === s ? "var(--op-teal)" : "var(--op-border)",
                      color: status === s ? "var(--op-teal)" : "var(--op-ink)",
                    }}
                  >
                    {humanOrderStatus(s)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div
          className="rounded-xl border p-4 text-xs space-y-1"
          style={{
            backgroundColor:
              sim.outcome === "agent_approvable"
                ? "var(--op-sage-soft)"
                : sim.outcome === "manager_required"
                ? "var(--op-amber-soft)"
                : "var(--op-rose-soft)",
            borderColor: "var(--op-border)",
          }}
        >
          <div className="font-semibold">Predicted Route</div>
          <div>{sim.headline}</div>
        </div>
      </div>
    </div>
  );
}
