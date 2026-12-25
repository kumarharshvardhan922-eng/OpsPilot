import type { AuditLog, Order, Ticket } from "@/lib/types";
import { formatInr } from "@/lib/format";

export function getDbStateDiff(
  ticket: Ticket,
  order: Order | null | undefined,
  selectedAction: "issue_refund" | "create_replacement_order" | "reject"
): string {
  const oid = ticket.order_id ?? order?.id;
  if (selectedAction === "reject") {
    return oid
      ? `#${oid}: No DB change · ticket marked rejected`
      : "No DB change · ticket marked rejected";
  }
  const currentStatus = order?.status ?? "delivered";
  const nextStatus =
    selectedAction === "create_replacement_order"
      ? "replacement_created"
      : "refunded";
  const amt = ticket.amount_inr ?? order?.amount_inr;
  const amtStr = amt != null ? ` · ${formatInr(amt)} committed` : "";
  return `#${oid ?? "—"}: ${currentStatus} → ${nextStatus} · +1 audit_logs row${amtStr}`;
}

export function getCheckpointAge(isoTimestamp: string | null | undefined): {
  label: string;
  severity: "normal" | "aging" | "overdue";
} {
  if (!isoTimestamp) {
    return { label: "Paused", severity: "normal" };
  }
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) {
    return { label: "Paused", severity: "normal" };
  }
  const mins = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
  if (mins < 60) {
    return {
      label: mins === 0 ? "Paused just now" : `Paused ${mins}m ago`,
      severity: "normal",
    };
  }
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  const label = rem > 0 ? `Paused ${hrs}h ${rem}m ago` : `Paused ${hrs}h ago`;
  return {
    label,
    severity: hrs >= 4 ? "overdue" : "aging",
  };
}

export function getExposureBreakdown(pendingTickets: Ticket[]): {
  totalInr: number;
  agentInr: number;
  agentCount: number;
  managerInr: number;
  managerCount: number;
} {
  let agentInr = 0;
  let agentCount = 0;
  let managerInr = 0;
  let managerCount = 0;

  for (const t of pendingTickets) {
    const amt = t.amount_inr ?? 0;
    const isManagerOnly =
      amt > 5000 || t.triage_action === "escalate_to_manager";
    if (isManagerOnly) {
      managerInr += amt;
      managerCount += 1;
    } else {
      agentInr += amt;
      agentCount += 1;
    }
  }

  return {
    totalInr: agentInr + managerInr,
    agentInr,
    agentCount,
    managerInr,
    managerCount,
  };
}

export function getCustomerClaimStats(
  customerNameOrEmail: string,
  orders: Order[],
  tickets: Ticket[]
): { orderCount: number; priorDenials: number; label: string } {
  const key = customerNameOrEmail.trim().toLowerCase();
  if (!key) {
    return { orderCount: 0, priorDenials: 0, label: "No history" };
  }
  const custOrders = orders.filter(
    (o) =>
      o.customer_name.toLowerCase() === key || o.email.toLowerCase() === key
  );
  const orderIds = new Set(custOrders.map((o) => o.id));
  const priorDenials = tickets.filter(
    (t) =>
      t.order_id != null &&
      orderIds.has(t.order_id) &&
      (t.status === "denied" || t.status === "rejected")
  ).length;

  const orderWord = custOrders.length === 1 ? "1 order" : `${custOrders.length} orders`;
  const denialPart =
    priorDenials === 0
      ? "clean history"
      : priorDenials === 1
      ? "1 prior denial"
      : `${priorDenials} prior denials`;
  return {
    orderCount: custOrders.length,
    priorDenials,
    label: `${orderWord} · ${denialPart}`,
  };
}

export function getIntegrityCheck(
  orders: Order[],
  auditLogs: AuditLog[]
): { mutatedOrders: number; auditCommits: number; balanced: boolean } {
  const mutatedOrders = orders.filter(
    (o) => o.status === "refunded" || o.status === "replacement_created"
  ).length;
  const auditCommits = auditLogs.length;
  return {
    mutatedOrders,
    auditCommits,
    balanced: auditCommits >= mutatedOrders,
  };
}
