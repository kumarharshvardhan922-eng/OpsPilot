export type UserRole = "support_agent" | "ops_manager" | "auditor";

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
}

export interface AuthConfig {
  demo_accounts_enabled: boolean;
}

export interface HealthResponse {
  status: string;
  postgres: string;
  mcp: string;
}

export type TicketStatus =
  | "pending_approval"
  | "approved"
  | "rejected"
  | "denied"
  | "needs_info"
  | "failed";

export interface EvidenceEntry {
  tool: string;
  args: unknown;
  result: unknown;
  recorded_at: string;
}

export interface TimelineEntry {
  event: string;
  actor: string;
  detail: string;
  at: string;
}

export interface Ticket {
  thread_id: string;
  status: TicketStatus;
  order_id: number | null;
  triage_action: string | null;
  amount_inr: number | null;
  summary: string | null;
  interrupt: Record<string, unknown> | null;
  reviewer_note: string | null;
  execution_result: string | null;
  created_by_email?: string | null;
  reviewed_by_email?: string | null;
  reviewed_by_role?: string | null;
  evidence_count?: number;
  evidence_trace?: EvidenceEntry[] | null;
  timeline?: TimelineEntry[];
  created_at: string | null;
  updated_at: string | null;
}

export type RunTicketResponse = Ticket;

export interface DecisionPayload {
  approved: boolean;
  reviewer_note: string;
  action?: "issue_refund" | "create_replacement_order";
}

export interface Order {
  id: number;
  customer_id: number;
  item_name: string;
  amount_inr: number;
  status: "delivered" | "refunded" | "replacement_created";
  delivered_at: string;
  days_since_delivery: number;
  customer_name: string;
  email: string;
  tier: "standard" | "vip";
}

export interface AuditLog {
  id: number;
  order_id: number;
  actor: "human" | "agent";
  action: string;
  details: string;
  created_at: string;
}
