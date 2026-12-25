"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Box,
  Code2,
  Download,
  Filter,
  Maximize2,
  Palette,
  Rows3,
  Search,
  Sparkles,
} from "lucide-react";
import type { Order, Ticket, User } from "@/lib/types";
import { formatInr, humanTicketStatus } from "@/lib/format";

export interface PaletteItem {
  id: string;
  group: "Actions" | "Orders" | "Tickets";
  label: string;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  user: User;
  orders: Order[];
  tickets: Ticket[];
  onFilterOver5000: () => void;
  onQuickSubmit: (msg: string) => void;
  onOpenLabMode: (mode: "topology" | "policy-cube") => void;
  onExportAuditCsv: () => void;
  onToggleTheme: () => void;
  onToggleDensity: () => void;
  onToggleFocusQueue: () => void;
  onToggleTechIds: () => void;
  onToggleBgTexture: () => void;
  onOpenTicket: (t: Ticket) => void;
  onInspectOrder: (orderId: number) => void;
}

export default function CommandPalette({
  open,
  onClose,
  user,
  orders,
  tickets,
  onFilterOver5000,
  onQuickSubmit,
  onOpenLabMode,
  onExportAuditCsv,
  onToggleTheme,
  onToggleDensity,
  onToggleFocusQueue,
  onToggleTechIds,
  onToggleBgTexture,
  onOpenTicket,
  onInspectOrder,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      const id = setTimeout(() => {
        setQuery("");
        setActiveIdx(0);
        inputRef.current?.focus();
      }, 10);
      return () => clearTimeout(id);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const isOperator = user.role !== "auditor";
    const canExport = user.role === "ops_manager" || user.role === "auditor";

    const actions: PaletteItem[] = [
      {
        id: "filter-5000",
        group: "Actions",
        label: "Filter: Over ₹5,000",
        sublabel: "Show high-value manager escalations",
        icon: Filter,
        onSelect: onFilterOver5000,
      },
      ...(isOperator
        ? [
            {
              id: "qs-4824",
              group: "Actions" as const,
              label: "Quick Submit: Order #4824",
              sublabel: "4K Monitor (₹18,500 · Standard · 2d)",
              icon: Sparkles,
              onSelect: () =>
                onQuickSubmit(
                  "My order #4824 4K monitor arrived cracked. Refund it please."
                ),
            },
            {
              id: "qs-4822",
              group: "Actions" as const,
              label: "Quick Submit: Order #4822",
              sublabel: "USB-C Dock (₹1,800 · Standard · 12d)",
              icon: Sparkles,
              onSelect: () => onQuickSubmit("I want a refund for order #4822."),
            },
          ]
        : []),
      {
        id: "lab-cube",
        group: "Actions",
        label: "Open 3D Policy Cube",
        sublabel: "Inspect ₹5,000 escalation plane",
        icon: Box,
        onSelect: () => onOpenLabMode("policy-cube"),
      },
      {
        id: "lab-topo",
        group: "Actions",
        label: "Open 3D Topology",
        sublabel: "Web → API → MCP → Postgres",
        icon: Box,
        onSelect: () => onOpenLabMode("topology"),
      },
      ...(canExport
        ? [
            {
              id: "export-audit",
              group: "Actions" as const,
              label: "Export Audit CSV",
              sublabel: "Download committed DB mutations",
              icon: Download,
              onSelect: onExportAuditCsv,
            },
          ]
        : []),
      {
        id: "toggle-theme",
        group: "Actions",
        label: "Switch Theme (Porcelain / Graphite)",
        icon: Palette,
        onSelect: onToggleTheme,
      },
      {
        id: "toggle-density",
        group: "Actions",
        label: "Toggle Compact Density",
        icon: Rows3,
        onSelect: onToggleDensity,
      },
      {
        id: "toggle-focus",
        group: "Actions",
        label: "Toggle Focus Queue",
        icon: Maximize2,
        onSelect: onToggleFocusQueue,
      },
      {
        id: "toggle-tech",
        group: "Actions",
        label: "Toggle Technical IDs",
        icon: Code2,
        onSelect: onToggleTechIds,
      },
      {
        id: "toggle-bg",
        group: "Actions",
        label: "Toggle Background Texture (Clean / Texture)",
        icon: Palette,
        onSelect: onToggleBgTexture,
      },
    ];

    const orderItems: PaletteItem[] = orders.map((o) => ({
      id: `order-${o.id}`,
      group: "Orders",
      label: `Order #${o.id} · ${o.item_name}`,
      sublabel: `${o.customer_name} · ${formatInr(o.amount_inr)}`,
      icon: Box,
      onSelect: () => onInspectOrder(o.id),
    }));

    const ticketItems: PaletteItem[] = tickets.slice(0, 12).map((t) => ({
      id: `ticket-${t.thread_id}`,
      group: "Tickets",
      label: t.order_id ? `Ticket Order #${t.order_id}` : `Ticket ${t.thread_id}`,
      sublabel: `${humanTicketStatus(t.status)} · ${formatInr(t.amount_inr)}`,
      icon: Search,
      onSelect: () => onOpenTicket(t),
    }));

    const all = [...actions, ...orderItems, ...ticketItems];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 14);
    return all
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.sublabel ?? "").toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [
    query,
    user.role,
    orders,
    tickets,
    onFilterOver5000,
    onQuickSubmit,
    onOpenLabMode,
    onExportAuditCsv,
    onToggleTheme,
    onToggleDensity,
    onToggleFocusQueue,
    onToggleTechIds,
    onToggleBgTexture,
    onOpenTicket,
    onInspectOrder,
  ]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => (items.length ? (i + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) =>
          items.length ? (i - 1 + items.length) % items.length : 0
        );
      } else if (e.key === "Enter" && items[activeIdx]) {
        e.preventDefault();
        items[activeIdx].onSelect();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, items, activeIdx, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border shadow-2xl"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-hairline)",
              color: "var(--ink-primary)",
            }}
          >
            <div
              className="flex items-center gap-2.5 border-b px-4 py-3"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              <Search
                className="h-4 w-4 shrink-0"
                strokeWidth={1.6}
                style={{ color: "var(--ink-muted)" }}
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIdx(0);
                }}
                placeholder="Type a command, order #, customer, or ticket…"
                className="w-full bg-transparent text-sm focus:outline-none"
              />
              <kbd
                className="rounded border px-1.5 py-0.5 text-[10px]"
                style={{
                  borderColor: "var(--border-hairline)",
                  color: "var(--ink-muted)",
                }}
              >
                ESC
              </kbd>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
              {items.length === 0 ? (
                <div
                  className="py-8 text-center text-xs"
                  style={{ color: "var(--ink-muted)" }}
                >
                  No matching commands or records.
                </div>
              ) : (
                items.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === activeIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => {
                        item.onSelect();
                        onClose();
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors"
                      style={{
                        backgroundColor: active
                          ? "var(--brand-soft)"
                          : "transparent",
                        color: active ? "var(--brand)" : "var(--ink-primary)",
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0" strokeWidth={1.6} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {item.label}
                          </div>
                          {item.sublabel && (
                            <div
                              className="truncate text-[11px]"
                              style={{ color: "var(--ink-muted)" }}
                            >
                              {item.sublabel}
                            </div>
                          )}
                        </div>
                      </div>
                      <span
                        className="ml-2 shrink-0 text-[10px]"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        {item.group}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
