"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import AppShell, { type NavView } from "@/components/AppShell";
import CommandPalette from "@/components/CommandPalette";
import DecisionDrawer from "@/components/DecisionDrawer";
import OverviewView, {
  SubmitTicketPanel,
} from "@/components/views/OverviewView";
import {
  AuditTrailView,
  OrdersView,
  PolicyRulesView,
  TicketsView,
} from "@/components/views/DataViews";
import SystemLabHero from "@/components/SystemLabHero";
import type { LabMode } from "@/components/SystemLab3D";
import { useTheme } from "@/lib/theme";
import { exportToCsv } from "@/lib/format";
import type { AuditLog, HealthResponse, Order, Ticket } from "@/lib/types";

const TECH_IDS_KEY = "opspilot-tech-ids";
const DENSITY_KEY = "opspilot-density";
const BG_TEXTURE_KEY = "opspilot-bg-texture";

export default function OpsPilotWorkspace() {
  const router = useRouter();
  const { user, loading, logout, refreshAuth } = useAuth();
  const { theme, setTheme } = useTheme();

  const [activeView, setActiveView] = useState<NavView>("overview");
  const [searchQuery, setSearchQuery] = useState("");
  const [techIds, setTechIds] = useState(false);
  const [compactDensity, setCompactDensity] = useState(false);
  const [focusQueue, setFocusQueue] = useState(false);
  const [bgTexture, setBgTexture] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState("");

  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitCallout, setSubmitCallout] = useState<Ticket | null>(null);

  const [drawerTicket, setDrawerTicket] = useState<Ticket | null>(null);
  const [labInitialMode, setLabInitialMode] = useState<LabMode>("topology");
  const [focusedOrderId, setFocusedOrderId] = useState<number | null>(null);

  useEffect(() => {
    const id = setTimeout(() => {
      try {
        if (window.localStorage.getItem(TECH_IDS_KEY) === "true") {
          setTechIds(true);
        }
        if (window.localStorage.getItem(DENSITY_KEY) === "compact") {
          setCompactDensity(true);
          document.documentElement.dataset.density = "compact";
        }
        if (window.localStorage.getItem(BG_TEXTURE_KEY) === "off") {
          setBgTexture(false);
        }
      } catch {}
    }, 0);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function toggleBgTexture() {
    setBgTexture((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(BG_TEXTURE_KEY, next ? "on" : "off");
      } catch {}
      return next;
    });
  }

  function toggleTechIds() {
    setTechIds((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(TECH_IDS_KEY, String(next));
      } catch {}
      return next;
    });
  }

  function toggleDensity() {
    setCompactDensity((prev) => {
      const next = !prev;
      document.documentElement.dataset.density = next ? "compact" : "comfortable";
      try {
        window.localStorage.setItem(
          DENSITY_KEY,
          next ? "compact" : "comfortable"
        );
      } catch {}
      return next;
    });
  }

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  const refreshAll = useCallback(async () => {
    if (!user) return;
    try {
      const [hRes, tRes, oRes, aRes] = await Promise.all([
        fetch("/api/backend/health", { cache: "no-store" }),
        fetch("/api/backend/tickets", {
          cache: "no-store",
          credentials: "include",
        }),
        fetch("/api/backend/orders", {
          cache: "no-store",
          credentials: "include",
        }),
        fetch("/api/backend/audit-logs?limit=50", {
          cache: "no-store",
          credentials: "include",
        }),
      ]);

      if (tRes.status === 401 || oRes.status === 401 || aRes.status === 401) {
        await refreshAuth();
        router.replace("/login?expired=1");
        return;
      }

      if (hRes.ok) {
        setHealth((await hRes.json()) as HealthResponse);
        setReconnecting(false);
      } else {
        setReconnecting(true);
      }

      if (tRes.ok) setTickets((await tRes.json()) as Ticket[]);
      if (oRes.ok) setOrders((await oRes.json()) as Order[]);
      if (aRes.ok) setAuditLogs((await aRes.json()) as AuditLog[]);

      setLastUpdated(new Date().toLocaleTimeString("en-IN"));
    } catch {
      setReconnecting(true);
    } finally {
      setInitialLoading(false);
    }
  }, [user, refreshAuth, router]);

  useEffect(() => {
    if (!user) return;
    const id = setTimeout(() => {
      void refreshAll();
    }, 0);
    return () => clearTimeout(id);
  }, [user, refreshAll]);

  useEffect(() => {
    if (!user) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && !submittingTicket) {
        void refreshAll();
      }
    }, 10000);
    return () => clearInterval(id);
  }, [user, submittingTicket, refreshAll]);

  const pendingTickets = useMemo(
    () => tickets.filter((t) => t.status === "pending_approval"),
    [tickets]
  );

  async function handleSubmitTicket(message: string, idempotencyKey?: string) {
    setSubmittingTicket(true);
    setSubmitError(null);
    try {
      const headers: Record<string, string> = {
        "content-type": "application/json",
      };
      if (idempotencyKey) {
        headers["idempotency-key"] = idempotencyKey;
      }
      const res = await fetch("/api/backend/tickets/run", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          user_message: message,
          ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
        }),
      });
      if (res.status === 401) {
        await refreshAuth();
        router.replace("/login?expired=1");
        return;
      }
      if (!res.ok) {
        const txt = await res.text();
        try {
          const parsed = JSON.parse(txt) as { detail?: string };
          setSubmitError(parsed.detail ?? `HTTP ${res.status}`);
        } catch {
          setSubmitError(txt || `HTTP ${res.status}`);
        }
        return;
      }
      const data = (await res.json()) as Ticket;
      setSubmitCallout(data);
      await refreshAll();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to submit ticket."
      );
    } finally {
      setSubmittingTicket(false);
    }
  }

  function jumpToPolicyCube(orderId: number) {
    setFocusedOrderId(orderId);
    setLabInitialMode("policy-cube");
    setActiveView("lab");
  }

  if (loading || !user) {
    return (
      <main className="min-h-screen flex items-center justify-center text-sm opacity-70">
        Checking session…
      </main>
    );
  }

  const drawerOrder =
    drawerTicket?.order_id != null
      ? orders.find((o) => o.id === drawerTicket.order_id) ?? null
      : null;

  return (
    <>
      <AppShell
        activeView={activeView}
        onSelectView={setActiveView}
        pendingCount={pendingTickets.length}
        user={user}
        onLogout={async () => {
          await logout();
          router.replace("/login");
        }}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onOpenPalette={() => setPaletteOpen(true)}
        health={health}
        reconnecting={reconnecting}
        lastUpdated={lastUpdated}
        onRefreshAll={() => void refreshAll()}
        techIds={techIds}
        onToggleTechIds={toggleTechIds}
        compactDensity={compactDensity}
        onToggleDensity={toggleDensity}
        focusQueue={focusQueue}
        onToggleFocusQueue={() => setFocusQueue((v) => !v)}
        bgTexture={bgTexture}
        onToggleBgTexture={toggleBgTexture}
      >
        {activeView === "overview" && (
          <OverviewView
            user={user}
            tickets={tickets}
            orders={orders}
            auditLogs={auditLogs}
            pendingTickets={pendingTickets}
            initialLoading={initialLoading}
            focusQueue={focusQueue}
            techIds={techIds}
            submittingTicket={submittingTicket}
            submitError={submitError}
            submitCallout={submitCallout}
            onSubmitTicket={handleSubmitTicket}
            onOpenDecision={setDrawerTicket}
            onDecisionSuccess={refreshAll}
            onSelectView={setActiveView}
            onJumpToPolicyCube={jumpToPolicyCube}
          />
        )}

        {activeView === "approvals" && (
          <TicketsView
            tickets={tickets}
            user={user}
            techIds={techIds}
            searchQuery={searchQuery}
            initialFilter="pending_approval"
            onOpenDecision={setDrawerTicket}
          />
        )}

        {activeView === "new-ticket" && (
          <div className="max-w-2xl">
            <SubmitTicketPanel
              user={user}
              submittingTicket={submittingTicket}
              submitError={submitError}
              submitCallout={submitCallout}
              onSubmitTicket={handleSubmitTicket}
              onOpenDecision={setDrawerTicket}
            />
          </div>
        )}

        {activeView === "tickets" && (
          <TicketsView
            tickets={tickets}
            user={user}
            techIds={techIds}
            searchQuery={searchQuery}
            onOpenDecision={setDrawerTicket}
          />
        )}

        {activeView === "orders" && (
          <OrdersView
            orders={orders}
            searchQuery={searchQuery}
            onInspectInCube={jumpToPolicyCube}
          />
        )}

        {activeView === "audit" && (
          <AuditTrailView
            auditLogs={auditLogs}
            user={user}
            onSelectView={setActiveView}
          />
        )}

        {activeView === "lab" && (
          <SystemLabHero
            key={labInitialMode}
            orders={orders}
            pendingTickets={pendingTickets}
            focusedOrderId={focusedOrderId}
            initialMode={labInitialMode}
            onSelectOrder={(o) => setFocusedOrderId(o.id)}
            onSelectTicket={setDrawerTicket}
            onJumpToOrders={(orderId) => {
              setSearchQuery(String(orderId));
              setActiveView("orders");
            }}
          />
        )}

        {activeView === "policy" && <PolicyRulesView />}
      </AppShell>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        user={user}
        orders={orders}
        tickets={tickets}
        onFilterOver5000={() => {
          setActiveView("approvals");
          setSearchQuery("4824");
        }}
        onQuickSubmit={(msg) => {
          setActiveView("overview");
          void handleSubmitTicket(msg);
        }}
        onOpenLabMode={(m) => {
          setLabInitialMode(m);
          setActiveView("lab");
        }}
        onExportAuditCsv={() =>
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
        onToggleTheme={() =>
          setTheme(theme === "porcelain" ? "graphite" : "porcelain")
        }
        onToggleDensity={toggleDensity}
        onToggleFocusQueue={() => setFocusQueue((v) => !v)}
        onToggleTechIds={toggleTechIds}
        onToggleBgTexture={toggleBgTexture}
        onOpenTicket={setDrawerTicket}
        onInspectOrder={jumpToPolicyCube}
      />

      <DecisionDrawer
        key={drawerTicket?.thread_id ?? "closed"}
        ticket={drawerTicket}
        order={drawerOrder}
        orders={orders}
        tickets={tickets}
        user={user}
        techIds={techIds}
        onClose={() => setDrawerTicket(null)}
        onDecisionSuccess={refreshAll}
      />
    </>
  );
}
