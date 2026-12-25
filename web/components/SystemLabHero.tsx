"use client";

import React, { Component, useState } from "react";
import dynamic from "next/dynamic";
import { RotateCcw, Sparkles } from "lucide-react";
import type { Order, Ticket } from "@/lib/types";
import { evaluateOrderPolicy, formatInr, humanTier } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import type { LabMode } from "@/components/SystemLab3D";

const SystemLab3D = dynamic(() => import("@/components/SystemLab3D"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-xs opacity-70">
      Initializing 3D System Lab…
    </div>
  ),
});

class LabErrorBoundary extends Component<
  { children: React.ReactNode; onError: () => void },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; onError: () => void }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

interface SystemLabHeroProps {
  orders: Order[];
  pendingTickets: Ticket[];
  focusedOrderId: number | null;
  initialMode?: LabMode;
  compact?: boolean;
  onSelectOrder: (order: Order) => void;
  onSelectTicket: (ticket: Ticket) => void;
  onJumpToOrders?: (orderId: number) => void;
}

export default function SystemLabHero({
  orders,
  pendingTickets,
  focusedOrderId,
  initialMode = "topology",
  compact = false,
  onSelectOrder,
  onSelectTicket,
  onJumpToOrders,
}: SystemLabHeroProps) {
  const { theme } = useTheme();
  const [mode, setMode] = useState<LabMode>(initialMode);
  const [renderMode, setRenderMode] = useState<"3d" | "2d">("3d");
  const [webglFailed, setWebglFailed] = useState(false);
  const [previewRestart, setPreviewRestart] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [inspectedOrder, setInspectedOrder] = useState<Order | null>(null);
  const [orbitUnlocked, setOrbitUnlocked] = useState(false);

  const effectiveMode: "3d" | "2d" = webglFailed ? "2d" : renderMode;

  function handleOrderPick(order: Order) {
    setInspectedOrder(order);
    onSelectOrder(order);
  }

  return (
    <div
      className="rounded-2xl border overflow-hidden"
      style={{
        backgroundColor: "var(--op-surface)",
        borderColor: "var(--op-border)",
        boxShadow: "var(--op-shadow)",
      }}
    >
      {/* Top Controls Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3"
        style={{ borderColor: "var(--op-border)" }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "topology", label: "Topology" },
              { id: "policy-cube", label: "Policy Cube" },
              { id: "vault", label: "Checkpoint Vault" },
            ] as Array<{ id: LabMode; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor:
                  mode === tab.id ? "var(--op-teal-soft)" : "var(--op-subtle)",
                borderColor:
                  mode === tab.id ? "var(--op-teal)" : "var(--op-border)",
                color: mode === tab.id ? "var(--op-teal)" : "var(--op-ink)",
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Preview Restart State (visual-only) */}
          <button
            type="button"
            onClick={() => setPreviewRestart((v) => !v)}
            title="UI preview only — does not stop Docker"
            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: previewRestart
                ? "var(--op-amber-soft)"
                : "var(--op-subtle)",
              borderColor: previewRestart
                ? "var(--op-amber)"
                : "var(--op-border)",
              color: previewRestart ? "var(--op-amber)" : "var(--op-muted)",
            }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {previewRestart ? "Restart Preview ON (UI only)" : "Preview Restart State"}
          </button>

          {/* Synchronized 3D | 2D Toggle */}
          <div
            className="inline-flex rounded-lg border p-0.5"
            style={{
              backgroundColor: "var(--op-subtle)",
              borderColor: "var(--op-border)",
            }}
          >
            <button
              type="button"
              disabled={webglFailed}
              onClick={() => setRenderMode("3d")}
              className="rounded-md px-2.5 py-1 text-xs font-semibold disabled:opacity-40"
              style={{
                backgroundColor:
                  effectiveMode === "3d" ? "var(--op-surface)" : "transparent",
                color:
                  effectiveMode === "3d" ? "var(--op-teal)" : "var(--op-muted)",
              }}
            >
              3D
            </button>
            <button
              type="button"
              onClick={() => setRenderMode("2d")}
              className="rounded-md px-2.5 py-1 text-xs font-semibold"
              style={{
                backgroundColor:
                  effectiveMode === "2d" ? "var(--op-surface)" : "transparent",
                color:
                  effectiveMode === "2d" ? "var(--op-teal)" : "var(--op-muted)",
              }}
            >
              2D
            </button>
          </div>

          {effectiveMode === "3d" && (
            <>
              <button
                type="button"
                onClick={() => setOrbitUnlocked((v) => !v)}
                className="sm:hidden rounded-lg border px-2 py-1 text-[11px] font-medium"
                style={{
                  backgroundColor: orbitUnlocked
                    ? "var(--brand-soft)"
                    : "var(--bg-recessed)",
                  borderColor: "var(--border-hairline)",
                }}
              >
                {orbitUnlocked ? "Lock Scroll" : "Unlock Orbit"}
              </button>
              <button
                type="button"
                onClick={() => setResetSignal((n) => n + 1)}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
                style={{
                  backgroundColor: "var(--op-subtle)",
                  borderColor: "var(--op-border)",
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Camera
              </button>
            </>
          )}
        </div>
      </div>

      {/* Stage Area */}
      <div
        className={`relative w-full ${compact ? "h-72" : "h-[430px]"}`}
        style={{ touchAction: orbitUnlocked ? "none" : "pan-y" }}
      >
        {/* Synchronized Status Badge */}
        <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2">
          <span
            className="rounded-full border px-2.5 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: "var(--op-surface)",
              borderColor: "var(--op-border)",
            }}
          >
            {effectiveMode === "3d" ? "3D Interactive View" : "2D Schematic View"}
          </span>
          {effectiveMode === "3d" && (
            <span
              className="rounded-full border px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
              style={{
                backgroundColor: "var(--op-surface)",
                borderColor: "var(--op-border)",
                color: "var(--op-muted)",
              }}
            >
              DRAG TO ORBIT
            </span>
          )}
        </div>

        {/* Inspected Order Pill */}
        {inspectedOrder && mode === "policy-cube" && (
          <div
            className="absolute right-3 top-3 z-10 flex items-center gap-3 rounded-xl border px-3 py-2 text-xs shadow-sm"
            style={{
              backgroundColor: "var(--op-surface)",
              borderColor: "var(--op-border)",
            }}
          >
            <div>
              <div className="font-semibold">
                Order #{inspectedOrder.id} · {formatInr(inspectedOrder.amount_inr)}
              </div>
              <div style={{ color: "var(--op-muted)" }}>
                {evaluateOrderPolicy(inspectedOrder).headline}
              </div>
            </div>
            {onJumpToOrders && (
              <button
                type="button"
                onClick={() => onJumpToOrders(inspectedOrder.id)}
                className="rounded-lg px-2.5 py-1 font-medium text-white"
                style={{ backgroundColor: "var(--op-teal)" }}
              >
                View Order
              </button>
            )}
          </div>
        )}

        {effectiveMode === "3d" ? (
          <LabErrorBoundary
            onError={() => {
              setWebglFailed(true);
              setRenderMode("2d");
            }}
          >
            <SystemLab3D
              mode={mode}
              theme={theme}
              orders={orders}
              pendingTickets={pendingTickets}
              focusedOrderId={focusedOrderId}
              previewRestart={previewRestart}
              resetSignal={resetSignal}
              onSelectOrder={handleOrderPick}
              onSelectTicket={onSelectTicket}
              onWebglError={() => {
                setWebglFailed(true);
                setRenderMode("2d");
              }}
            />
          </LabErrorBoundary>
        ) : (
          /* Synchronized 2D Schematic View */
          <div
            className="flex h-full flex-col justify-center p-6 pt-12 overflow-y-auto"
            style={{ backgroundColor: "var(--op-subtle)" }}
          >
            {mode === "topology" && (
              <div className="grid gap-3 sm:grid-cols-4">
                {[
                  { name: "Next.js Web", desc: "Port 3000 · /api/backend/*" },
                  {
                    name: "FastAPI + LangGraph",
                    desc: previewRestart
                      ? "UI Restart Preview (checkpoints safe)"
                      : "Port 8000 · RBAC + StateGraph",
                    warn: previewRestart,
                  },
                  { name: "MCP Server", desc: "Port 8001 · FOR UPDATE lock" },
                  { name: "PostgreSQL 18", desc: "Port 5432 · Seed + Checkpoints" },
                ].map((n) => (
                  <div
                    key={n.name}
                    className="rounded-xl border p-4 text-xs space-y-1"
                    style={{
                      backgroundColor: "var(--op-surface)",
                      borderColor: n.warn ? "var(--op-amber)" : "var(--op-border)",
                    }}
                  >
                    <div className="font-semibold">{n.name}</div>
                    <div style={{ color: n.warn ? "var(--op-amber)" : "var(--op-muted)" }}>
                      {n.desc}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {mode === "policy-cube" && (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {orders.map((o) => {
                  const ev = evaluateOrderPolicy(o);
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => handleOrderPick(o)}
                      className="flex items-center justify-between rounded-xl border p-3 text-left text-xs"
                      style={{
                        backgroundColor: "var(--op-surface)",
                        borderColor:
                          focusedOrderId === o.id
                            ? "var(--op-teal)"
                            : "var(--op-border)",
                      }}
                    >
                      <div>
                        <div className="font-semibold">
                          #{o.id} · {o.item_name} ({humanTier(o.tier)})
                        </div>
                        <div style={{ color: "var(--op-muted)" }}>{ev.headline}</div>
                      </div>
                      <span className="font-semibold tabular-nums">
                        {formatInr(o.amount_inr)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {mode === "vault" && (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {pendingTickets.length === 0 ? (
                  <div
                    className="col-span-2 rounded-xl border p-6 text-center text-xs"
                    style={{
                      backgroundColor: "var(--op-surface)",
                      borderColor: "var(--op-border)",
                      color: "var(--op-muted)",
                    }}
                  >
                    Vault clear — 0 LangGraph checkpoints waiting for review.
                  </div>
                ) : (
                  pendingTickets.map((t) => (
                    <button
                      key={t.thread_id}
                      type="button"
                      onClick={() => onSelectTicket(t)}
                      className="flex items-center justify-between rounded-xl border p-3 text-left text-xs"
                      style={{
                        backgroundColor: "var(--op-surface)",
                        borderColor: "var(--op-amber)",
                      }}
                    >
                      <div>
                        <div className="font-semibold">
                          Order #{t.order_id ?? "—"} · {formatInr(t.amount_inr)}
                        </div>
                        <div style={{ color: "var(--op-muted)" }}>
                          Click to open Decision Drawer
                        </div>
                      </div>
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: "var(--op-amber-soft)",
                          color: "var(--op-amber)",
                        }}
                      >
                        Needs review
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Honest Live Footer */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-[11px]"
        style={{
          borderColor: "var(--op-border)",
          color: "var(--op-muted)",
        }}
      >
        <span>
          Connected to live OpsPilot API · PostgreSQL 18 + LangGraph checkpoints
        </span>
        {previewRestart && (
          <span style={{ color: "var(--op-amber)" }}>
            UI preview only — does not stop Docker
          </span>
        )}
      </div>
    </div>
  );
}
