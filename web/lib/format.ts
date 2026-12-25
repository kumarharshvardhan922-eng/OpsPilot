import type { Order, TicketStatus, UserRole } from "@/lib/types";

const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  pending_approval: "Needs review",
  approved: "Approved",
  rejected: "Rejected",
  denied: "Auto-denied",
  needs_info: "Needs order ID",
  failed: "Failed",
};

const ACTION_LABELS: Record<string, string> = {
  issue_refund: "Refund",
  create_replacement_order: "Replacement",
  escalate_to_manager: "Manager review",
  deny: "Auto-deny",
  ask_for_order_id: "Ask for order ID",
};

const ORDER_STATUS_LABELS: Record<string, string> = {
  delivered: "Delivered",
  refunded: "Refunded",
  replacement_created: "Replacement sent",
};

const ROLE_LABELS: Record<UserRole, string> = {
  support_agent: "Support Agent",
  ops_manager: "Ops Manager",
  auditor: "Auditor",
};

export function humanTicketStatus(status: string): string {
  return TICKET_STATUS_LABELS[status as TicketStatus] ?? status;
}

export function humanAction(action: string | null | undefined): string {
  if (!action) return "—";
  return ACTION_LABELS[action] ?? action;
}

export function humanOrderStatus(status: string): string {
  return ORDER_STATUS_LABELS[status] ?? status;
}

export function humanTier(tier: string): string {
  return tier.toLowerCase() === "vip" ? "VIP" : "Standard";
}

export function humanRole(role: UserRole | string): string {
  return ROLE_LABELS[role as UserRole] ?? role;
}

export function formatInr(amount: number | null | undefined): string {
  if (amount == null) return "—";
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function sanitizeCsvCell(value: unknown): string {
  const raw = value == null ? "" : String(value);
  const neutralized = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function exportToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<unknown>>
): void {
  const lines = [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface PolicyEvaluation {
  windowDays: number;
  windowOk: boolean;
  requiresManager: boolean;
  statusOk: boolean;
  eligible: boolean;
  outcome: "auto_deny" | "agent_approvable" | "manager_required" | "blocked_duplicate";
  headline: string;
}

export function evaluateOrderPolicy(order: Pick<Order, "amount_inr" | "days_since_delivery" | "tier" | "status">): PolicyEvaluation {
  const windowDays = order.tier === "vip" ? 14 : 7;
  const windowOk = order.days_since_delivery <= windowDays;
  const statusOk = order.status === "delivered";
  const requiresManager = order.amount_inr > 5000;

  if (!statusOk) {
    return {
      windowDays,
      windowOk,
      requiresManager,
      statusOk,
      eligible: false,
      outcome: "blocked_duplicate",
      headline: `Blocked — order is already ${humanOrderStatus(order.status).toLowerCase()}`,
    };
  }
  if (!windowOk) {
    return {
      windowDays,
      windowOk,
      requiresManager,
      statusOk,
      eligible: false,
      outcome: "auto_deny",
      headline: `Auto-denied — ${order.days_since_delivery}d exceeds ${windowDays}d ${humanTier(order.tier)} window`,
    };
  }
  if (requiresManager) {
    return {
      windowDays,
      windowOk,
      requiresManager,
      statusOk,
      eligible: true,
      outcome: "manager_required",
      headline: `Requires Ops Manager — ${formatInr(order.amount_inr)} exceeds ₹5,000 limit`,
    };
  }
  return {
    windowDays,
    windowOk,
    requiresManager,
    statusOk,
    eligible: true,
    outcome: "agent_approvable",
    headline: `Eligible — Support Agent or Ops Manager can approve`,
  };
}
