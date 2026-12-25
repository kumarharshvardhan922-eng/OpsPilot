"use client";

import { useState } from "react";
import {
  Activity,
  Box,
  ChevronRight,
  ClipboardCheck,
  Code2,
  FilePlus2,
  History,
  Image as ImageIcon,
  Inbox,
  LayoutGrid,
  LogOut,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  RefreshCw,
  Rows3,
  Scale,
  Search,
  Shield,
  Sun,
  X,
} from "lucide-react";
import type { HealthResponse, User } from "@/lib/types";
import { humanRole } from "@/lib/format";
import { useTheme } from "@/lib/theme";

export type NavView =
  | "overview"
  | "approvals"
  | "new-ticket"
  | "tickets"
  | "orders"
  | "audit"
  | "lab"
  | "policy";

interface AppShellProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  pendingCount: number;
  user: User;
  onLogout: () => Promise<void>;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenPalette: () => void;
  health: HealthResponse | null;
  reconnecting: boolean;
  lastUpdated: string;
  onRefreshAll: () => void;
  techIds: boolean;
  onToggleTechIds: () => void;
  compactDensity: boolean;
  onToggleDensity: () => void;
  focusQueue: boolean;
  onToggleFocusQueue: () => void;
  bgTexture: boolean;
  onToggleBgTexture: () => void;
  children: React.ReactNode;
}

const WORKSPACE_ITEMS: Array<{
  id: NavView;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "approvals", label: "Approvals", icon: ClipboardCheck },
  { id: "new-ticket", label: "New Ticket", icon: FilePlus2 },
  { id: "tickets", label: "Tickets", icon: History },
  { id: "orders", label: "Orders", icon: Inbox },
];

const GOVERNANCE_ITEMS: Array<{
  id: NavView;
  label: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  {
    id: "audit",
    label: "Audit Trail",
    subtitle: "Verified DB Mutations",
    icon: Shield,
  },
  { id: "lab", label: "3D System Lab", icon: Box },
  { id: "policy", label: "Policy Rules", icon: Scale },
];

export default function AppShell({
  activeView,
  onSelectView,
  pendingCount,
  user,
  onLogout,
  searchQuery,
  onSearchChange,
  onOpenPalette,
  health,
  reconnecting,
  lastUpdated,
  onRefreshAll,
  techIds,
  onToggleTechIds,
  compactDensity,
  onToggleDensity,
  focusQueue,
  onToggleFocusQueue,
  bgTexture,
  onToggleBgTexture,
  children,
}: AppShellProps) {
  const { theme, setTheme } = useTheme();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);

  const initials = user.full_name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const allItems = [...WORKSPACE_ITEMS, ...GOVERNANCE_ITEMS];
  const currentNav = allItems.find((n) => n.id === activeView) ?? allItems[0];

  function renderNavButton(item: {
    id: NavView;
    label: string;
    subtitle?: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }) {
    const Icon = item.icon;
    const isActive = activeView === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          onSelectView(item.id);
          setMobileNavOpen(false);
        }}
        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] transition-colors"
        style={{
          backgroundColor: isActive ? "var(--shell-dark-active)" : "transparent",
          color: isActive ? "var(--shell-text)" : "var(--shell-muted)",
          fontWeight: isActive ? 600 : 500,
        }}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span
            className="shrink-0"
            style={{
              color: isActive ? "var(--shell-brand-mint)" : "var(--shell-muted)",
            }}
          >
            <Icon className="h-4 w-4" strokeWidth={1.6} />
          </span>
          <span className="truncate">
            <span className="block leading-tight">{item.label}</span>
            {item.subtitle && (
              <span
                className="block text-[10px] font-normal"
                style={{ color: "var(--shell-muted)" }}
              >
                {item.subtitle}
              </span>
            )}
          </span>
        </span>
        {item.id === "approvals" && pendingCount > 0 ? (
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums"
            style={{
              backgroundColor: "var(--accent-review-soft)",
              color: "var(--accent-review)",
            }}
          >
            {pendingCount}
          </span>
        ) : isActive ? (
          <ChevronRight
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: "var(--shell-muted)" }}
          />
        ) : null}
      </button>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        {/* Brand Lockup */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold shadow-sm"
              style={{
                backgroundColor: "var(--shell-brand-mint)",
                color: "var(--shell-brand-ink)",
              }}
            >
              OP
            </div>
            <div>
              <div
                className="text-sm font-bold tracking-tight"
                style={{ color: "var(--shell-text)" }}
              >
                OpsPilot
              </div>
              <div
                className="text-[11px]"
                style={{ color: "var(--shell-muted)" }}
              >
                Operations Desk
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="rounded-lg p-1.5 lg:hidden"
            style={{ color: "var(--shell-muted)" }}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* WORKSPACE Group */}
        <div className="space-y-1.5">
          <div
            className="px-3 text-[10.5px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--shell-muted)" }}
          >
            Workspace
          </div>
          <nav className="space-y-0.5" aria-label="Workspace">
            {WORKSPACE_ITEMS.map(renderNavButton)}
          </nav>
        </div>

        {/* GOVERNANCE Group */}
        <div className="space-y-1.5">
          <div
            className="px-3 text-[10.5px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--shell-muted)" }}
          >
            Governance
          </div>
          <nav className="space-y-0.5" aria-label="Governance">
            {GOVERNANCE_ITEMS.map(renderNavButton)}
          </nav>
        </div>
      </div>

      {/* Bottom Profile Card */}
      <div
        className="mt-auto rounded-xl border p-3 space-y-2.5"
        style={{
          backgroundColor: "var(--shell-dark-surface)",
          borderColor: "var(--shell-dark-border)",
        }}
      >
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
            style={{
              backgroundColor: "var(--shell-dark-active)",
              color: "var(--shell-text)",
            }}
          >
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="truncate text-xs font-semibold"
              style={{ color: "var(--shell-text)" }}
            >
              {user.full_name}
            </div>
            <div
              className="truncate text-[11px]"
              style={{ color: "var(--shell-muted)" }}
            >
              {humanRole(user.role)}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void onLogout()}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors hover:opacity-90"
          style={{
            backgroundColor: "transparent",
            borderColor: "var(--shell-dark-border)",
            color: "var(--shell-text)",
          }}
        >
          <LogOut className="h-3.5 w-3.5" strokeWidth={1.6} />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="relative min-h-screen flex"
      style={{
        backgroundColor: bgTexture ? "transparent" : "var(--bg-canvas)",
        color: "var(--ink-primary)",
      }}
    >
      {bgTexture && <div aria-hidden="true" className="dashboard-backdrop" />}

      {/* Fixed Left Dark Sidebar */}
      {!focusQueue && (
        <aside
          className="relative z-20 hidden lg:block w-[236px] shrink-0 border-r"
          style={{
            backgroundColor: "var(--shell-dark)",
            borderColor: "var(--shell-dark-border)",
          }}
        >
          <div className="sticky top-0 h-screen overflow-y-auto">
            {sidebarContent}
          </div>
        </aside>
      )}

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside
            className="relative z-10 w-[236px] border-r"
            style={{
              backgroundColor: "var(--shell-dark)",
              borderColor: "var(--shell-dark-border)",
            }}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col bg-transparent">
        {/* Slim Top Header Bar */}
        <header
          className="sticky top-0 z-30 h-16 border-b"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-hairline)",
          }}
        >
          <div className="flex h-full items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-2.5 text-sm">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="rounded-lg border p-1.5 lg:hidden"
                style={{ borderColor: "var(--border-hairline)" }}
                aria-label="Open navigation"
              >
                <Menu className="h-4 w-4" strokeWidth={1.6} />
              </button>
              <span style={{ color: "var(--ink-muted)" }}>OpsPilot</span>
              <ChevronRight
                className="h-3.5 w-3.5"
                style={{ color: "var(--ink-muted)" }}
              />
              <span className="font-semibold">{currentNav.label}</span>
            </div>

            <div className="flex items-center gap-2">
              {/* Filter... ⌘K */}
              <div className="relative hidden sm:flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5"
                  strokeWidth={1.6}
                  style={{ color: "var(--ink-muted)" }}
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Filter…"
                  className="w-36 md:w-44 rounded-l-[10px] border py-1.5 pl-8 pr-2 text-xs focus:outline-none"
                  style={{
                    backgroundColor: "var(--bg-recessed)",
                    borderColor: "var(--border-hairline)",
                  }}
                />
                <button
                  type="button"
                  onClick={onOpenPalette}
                  title="Command Palette (Ctrl/Cmd+K)"
                  className="rounded-r-[10px] border border-l-0 px-2 py-1.5 font-mono text-[10px]"
                  style={{
                    backgroundColor: "var(--bg-recessed)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-muted)",
                  }}
                >
                  ⌘K
                </button>
              </div>

              {/* Health Pill */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setHealthOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor: reconnecting
                      ? "var(--accent-review-soft)"
                      : health
                      ? "var(--accent-approved-soft)"
                      : "var(--accent-blocked-soft)",
                    color: reconnecting
                      ? "var(--accent-review)"
                      : health
                      ? "var(--accent-approved)"
                      : "var(--accent-blocked)",
                  }}
                >
                  <Activity
                    className={`h-3.5 w-3.5 ${reconnecting ? "animate-pulse" : ""}`}
                    strokeWidth={1.6}
                  />
                  <span className="hidden md:inline">
                    {reconnecting
                      ? "Reconnecting…"
                      : health
                      ? "All systems healthy"
                      : "API offline"}
                  </span>
                </button>

                {healthOpen && (
                  <div
                    className="absolute right-0 mt-2 w-64 rounded-2xl border p-3 text-xs shadow-lg space-y-2 z-40"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-hairline)",
                      boxShadow: "var(--shadow-card)",
                    }}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>System Connectivity</span>
                      <button
                        type="button"
                        onClick={() => onRefreshAll()}
                        className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px]"
                        style={{ borderColor: "var(--border-hairline)" }}
                      >
                        <RefreshCw className="h-3 w-3" strokeWidth={1.6} />
                        Refresh
                      </button>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span style={{ color: "var(--ink-muted)" }}>API</span>
                        <span>{health?.status ?? "unreachable"}</span>
                      </div>
                      <div className="flex justify-between">
                        <span style={{ color: "var(--ink-muted)" }}>Postgres</span>
                        <span>{health?.postgres ?? "unknown"}</span>
                      </div>
                      <div className="flex justify-between">
                        <span style={{ color: "var(--ink-muted)" }}>MCP Server</span>
                        <span>{health?.mcp ?? "unknown"}</span>
                      </div>
                    </div>
                    {lastUpdated && (
                      <div
                        className="pt-1 border-t text-[11px] tabular-nums"
                        style={{
                          borderColor: "var(--border-hairline)",
                          color: "var(--ink-muted)",
                        }}
                      >
                        Updated {lastUpdated}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Density Toggle */}
              <button
                type="button"
                onClick={onToggleDensity}
                title="Toggle Comfortable / Compact density"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border"
                style={{
                  backgroundColor: compactDensity
                    ? "var(--brand-soft)"
                    : "var(--bg-surface)",
                  borderColor: "var(--border-hairline)",
                  color: compactDensity ? "var(--brand)" : "var(--ink-muted)",
                }}
              >
                <Rows3 className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>

              {/* Focus Mode */}
              <button
                type="button"
                onClick={onToggleFocusQueue}
                title={focusQueue ? "Exit Focus Mode" : "Focus Mode"}
                className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border"
                style={{
                  backgroundColor: focusQueue
                    ? "var(--brand-soft)"
                    : "var(--bg-surface)",
                  borderColor: "var(--border-hairline)",
                  color: focusQueue ? "var(--brand)" : "var(--ink-muted)",
                }}
              >
                {focusQueue ? (
                  <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                )}
              </button>

              {/* Texture Toggle */}
              <button
                type="button"
                onClick={onToggleBgTexture}
                title={bgTexture ? "Clean solid canvas" : "Textured backdrop"}
                className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-[10px] border"
                style={{
                  backgroundColor: bgTexture
                    ? "var(--brand-soft)"
                    : "var(--bg-surface)",
                  borderColor: "var(--border-hairline)",
                  color: bgTexture ? "var(--brand)" : "var(--ink-muted)",
                }}
              >
                <ImageIcon className="h-3.5 w-3.5" strokeWidth={1.6} />
              </button>

              {/* Technical IDs Toggle */}
              <button
                type="button"
                onClick={onToggleTechIds}
                className="inline-flex items-center gap-1 rounded-[10px] border px-2.5 py-1.5 text-xs font-medium"
                style={{
                  backgroundColor: techIds
                    ? "var(--accent-vip-soft)"
                    : "var(--bg-surface)",
                  borderColor: "var(--border-hairline)",
                  color: techIds ? "var(--accent-vip)" : "var(--ink-primary)",
                }}
              >
                <Code2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{techIds ? "DEV" : "EN"}</span>
              </button>

              {/* Theme Toggle */}
              <button
                type="button"
                onClick={() =>
                  setTheme(theme === "porcelain" ? "graphite" : "porcelain")
                }
                className="inline-flex items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-xs font-medium"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-hairline)",
                  color: "var(--ink-primary)",
                }}
              >
                {theme === "porcelain" ? (
                  <Sun className="h-3.5 w-3.5" strokeWidth={1.6} />
                ) : (
                  <Moon className="h-3.5 w-3.5" strokeWidth={1.6} />
                )}
                <span className="hidden sm:inline">
                  {theme === "porcelain" ? "Porcelain" : "Graphite"}
                </span>
              </button>
            </div>
          </div>

          {reconnecting && (
            <div
              className="border-t px-4 py-1.5 text-xs font-medium sm:px-6"
              style={{
                backgroundColor: "var(--accent-review-soft)",
                borderColor: "var(--border-hairline)",
                color: "var(--accent-review)",
              }}
            >
              Reconnecting to OpsPilot API — paused approvals stay safe in
              PostgreSQL
            </div>
          )}
        </header>

        {/* Main Content */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
