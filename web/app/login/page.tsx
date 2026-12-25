"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  Check,
  ChevronsUp,
  Eye,
  EyeOff,
  Headset,
  Loader2,
  Lock,
  Mail,
  Shield,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import type { AuthConfig, HealthResponse } from "@/lib/types";

const DEMO_ACCOUNTS = [
  {
    name: "Aarav Mehta",
    email: "aarav.agent@opspilot.local",
    role: "support_agent",
    scope: "Decide ≤ ₹5,000",
    icon: Headset,
  },
  {
    name: "Priya Nair",
    email: "priya.manager@opspilot.local",
    role: "ops_manager",
    scope: "Full access & escalations",
    icon: Briefcase,
  },
  {
    name: "Kabir Rao",
    email: "kabir.audit@opspilot.local",
    role: "auditor",
    scope: "Read-only audit trail",
    icon: Shield,
  },
];

function ExpiredSessionNotice() {
  const searchParams = useSearchParams();
  if (searchParams.get("expired") !== "1") return null;

  return (
    <div
      role="status"
      className="mt-4 rounded-xl border border-[#F5D0A9] bg-[#FDF3E3] px-3.5 py-2.5 text-xs font-medium text-[#92400E]"
    >
      Your session expired. Sign in again to continue.
    </div>
  );
}

function StatusPill({
  label,
  state,
}: {
  label: string;
  state: "checking" | "ok" | "down";
}) {
  if (state === "ok") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#213A4A] bg-[#132230]/90 px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1]">
        <Check className="h-3 w-3 text-[#5CD6C2]" strokeWidth={2.2} />
        {label} ok
      </span>
    );
  }
  if (state === "down") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#5B2635] bg-[#2B181E]/90 px-2.5 py-1 text-[11px] font-medium text-[#FECDD3]">
        <AlertCircle className="h-3 w-3 text-[#FB7185]" strokeWidth={2} />
        {label} down
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#213A4A] bg-[#132230]/70 px-2.5 py-1 text-[11px] font-medium text-[#8FA3B8]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#64748B]" />
      {label} …
    </span>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const { user, loading: authLoading, refreshAuth } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDemo, setSelectedDemo] = useState<string | null>(null);

  const [healthState, setHealthState] = useState<{
    api: "checking" | "ok" | "down";
    postgres: "checking" | "ok" | "down";
    mcp: "checking" | "ok" | "down";
  }>({
    api: "checking",
    postgres: "checking",
    mcp: "checking",
  });

  const [demoEnabled, setDemoEnabled] = useState(
    process.env.NEXT_PUBLIC_DEMO_MODE === "true"
  );

  useEffect(() => {
    if (!authLoading && user) {
      router.replace("/");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    let active = true;

    async function fetchHealth() {
      try {
        const res = await fetch("/api/backend/health", { cache: "no-store" });
        if (!active) return;
        if (res.ok) {
          const data = (await res.json()) as HealthResponse;
          setHealthState({
            api: data.status === "ok" ? "ok" : "down",
            postgres: data.postgres === "ok" ? "ok" : "down",
            mcp: data.mcp === "ok" ? "ok" : "down",
          });
        } else {
          setHealthState({ api: "down", postgres: "down", mcp: "down" });
        }
      } catch {
        if (active) {
          setHealthState({ api: "down", postgres: "down", mcp: "down" });
        }
      }
    }

    async function fetchConfig() {
      try {
        const res = await fetch("/api/backend/auth/config", {
          cache: "no-store",
        });
        if (!active || !res.ok) return;
        const cfg = (await res.json()) as AuthConfig;
        setDemoEnabled(Boolean(cfg.demo_accounts_enabled));
      } catch {
        // keep env fallback
      }
    }

    void fetchHealth();
    void fetchConfig();
    const id = setInterval(() => {
      void fetchHealth();
    }, 15000);

    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Please enter both your work email and password.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/backend/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: trimmedEmail, password }),
      });

      if (!res.ok) {
        if (res.status === 401) {
          setError("Invalid email or password.");
        } else if (res.status === 429) {
          setError("Too many attempts. Please wait a minute and try again.");
        } else if (res.status >= 500) {
          setError("OpsPilot API is unreachable right now.");
        } else {
          const text = await res.text();
          try {
            const parsed = JSON.parse(text) as { detail?: string };
            setError(parsed.detail ?? `Sign-in failed (HTTP ${res.status}).`);
          } catch {
            setError(text || `Sign-in failed (HTTP ${res.status}).`);
          }
        }
        return;
      }

      await refreshAuth();
      router.replace("/");
    } catch {
      setError("OpsPilot API is unreachable right now.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen w-full flex flex-col lg:grid lg:grid-cols-12">
      {/* Compact Mobile Top Header (< lg) */}
      <header className="lg:hidden bg-[#0E1A26] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-[#203345]">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-[#5CD6C2] text-xs font-bold text-[#0B1921]">
            OP
          </div>
          <div>
            <div className="text-sm font-semibold text-white leading-tight">
              OpsPilot
            </div>
            <div className="text-[11px] text-[#8FA3B8]">Operations Desk</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <StatusPill label="API" state={healthState.api} />
          <StatusPill label="Postgres" state={healthState.postgres} />
          <StatusPill label="MCP" state={healthState.mcp} />
        </div>
      </header>

      {/* Left Brand & Status Panel (Desktop) */}
      <aside className="hidden lg:flex lg:col-span-5 bg-[#0E1A26] relative overflow-hidden flex-col justify-between p-8 xl:p-12">
        {/* Top Brand Lockup */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#5CD6C2] text-xs font-bold text-[#0B1921]">
            OP
          </div>
          <div>
            <div className="text-white font-semibold tracking-tight text-lg leading-tight">
              OpsPilot
            </div>
            <div className="text-[#8FA3B8] text-xs">Operations Desk</div>
          </div>
        </div>

        {/* Center Hero Copy */}
        <div className="my-auto py-12 relative z-10">
          <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#152834] border border-[#23404F] text-[#5CD6C2] text-[11px] font-medium tracking-[0.08em] uppercase">
            OPERATIONS &amp; REFUNDS
          </span>

          <h1 className="mt-5 text-white font-bold text-3xl xl:text-[40px] leading-[1.12] tracking-[-0.025em] max-w-[380px]">
            Human-in-the-loop AI operations &amp; refund copilot
          </h1>

          <ul className="mt-8 space-y-3.5">
            {[
              { icon: Eye, text: "Read-only AI triage" },
              { icon: ChevronsUp, text: "Manager escalation above ₹5,000" },
              { icon: ShieldCheck, text: "Audit-logged writes" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.text} className="flex items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#162836] border border-[#213748] text-[#5CD6C2]">
                    <Icon className="h-4 w-4" strokeWidth={1.6} />
                  </span>
                  <span className="text-[#CBD5E1] text-sm font-normal">
                    {item.text}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Bottom-Right Decorative Inline SVG */}
        <svg
          aria-hidden="true"
          viewBox="0 0 420 300"
          className="pointer-events-none select-none absolute bottom-0 right-0 w-[380px] xl:w-[440px] opacity-90"
          fill="none"
        >
          <defs>
            <linearGradient id="gridFade" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#22384A" stopOpacity="0" />
              <stop offset="45%" stopColor="#22384A" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#22384A" stopOpacity="0.85" />
            </linearGradient>
          </defs>
          {/* Isometric grid */}
          <g stroke="url(#gridFade)" strokeWidth="0.8">
            <path d="M80 280 L380 110 M130 300 L420 135 M30 255 L330 85 M190 300 L420 170 M250 300 L420 205" />
            <path d="M120 140 L390 295 M170 115 L420 260 M70 170 L310 305 M220 90 L420 205 M40 205 L220 305" />
          </g>
          {/* Mint pathway */}
          <path
            d="M40 245 L145 185 L215 225 L268 195"
            stroke="#5CD6C2"
            strokeOpacity="0.45"
            strokeWidth="1.2"
          />
          {/* Stack of 3 floating translucent isometric diamond slabs */}
          <g transform="translate(275, 175)">
            {/* Bottom slab */}
            <polygon
              points="0,-24 44,0 0,24 -44,0"
              fill="#1A3A47"
              fillOpacity="0.7"
              stroke="#5CD6C2"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
            {/* Middle slab */}
            <polygon
              points="0,-38 44,-14 0,10 -44,-14"
              fill="#1E4654"
              fillOpacity="0.75"
              stroke="#5CD6C2"
              strokeOpacity="0.65"
              strokeWidth="1"
            />
            {/* Top slab */}
            <polygon
              points="0,-52 44,-28 0,-4 -44,-28"
              fill="#5CD6C2"
              fillOpacity="0.22"
              stroke="#5CD6C2"
              strokeOpacity="0.9"
              strokeWidth="1.2"
            />
          </g>
          {/* Smaller diamond node below-right */}
          <g transform="translate(345, 240)">
            <polygon
              points="0,-13 22,0 0,13 -22,0"
              fill="#1A3A47"
              fillOpacity="0.8"
              stroke="#5CD6C2"
              strokeOpacity="0.6"
              strokeWidth="1"
            />
          </g>
        </svg>

        {/* Bottom Live SYSTEM STATUS Footer */}
        <div className="relative z-10 pt-6">
          <div className="text-[10.5px] font-semibold tracking-[0.1em] text-[#7A90A4] uppercase mb-2.5">
            SYSTEM STATUS
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill label="API" state={healthState.api} />
            <StatusPill label="Postgres" state={healthState.postgres} />
            <StatusPill label="MCP" state={healthState.mcp} />
          </div>
        </div>
      </aside>

      {/* Right Auth Canvas */}
      <main className="flex-1 lg:col-span-7 bg-[#F4F6F8] flex items-center justify-center p-5 sm:p-8 lg:p-12">
        <div className="w-full max-w-[448px] bg-white rounded-2xl border border-[#E3E9F0] p-7 sm:p-9 shadow-[0_14px_34px_-16px_rgba(15,26,38,0.10)]">
          {/* Card Header */}
          <div>
            <div className="flex h-[42px] w-[42px] items-center justify-center rounded-xl bg-[#E6F6F0] text-[#0F5B4F]">
              <Lock className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <h2 className="mt-4 text-[22px] sm:text-2xl font-bold tracking-[-0.02em] text-[#0F1A26]">
              Sign in to Operations Desk
            </h2>
            <p className="mt-1.5 text-sm text-[#64748B]">
              Enter your operator credentials to access the dashboard.
            </p>
          </div>

          <Suspense fallback={null}>
            <ExpiredSessionNotice />
          </Suspense>

          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {error}
            </div>
          )}

          {/* Sign-In Form */}
          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-semibold text-[#1E293B] mb-1.5"
              >
                Work email
              </label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                  strokeWidth={1.6}
                />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@opspilot.local"
                  className="h-11 w-full rounded-[10px] border border-[#D5DFE8] bg-white pl-10 pr-3.5 text-sm text-[#0F1A26] placeholder-[#94A3B8] transition focus:border-[#0F5B4F] focus:outline-none focus:ring-2 focus:ring-[#0F5B4F]/20"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-semibold text-[#1E293B] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                  strokeWidth={1.6}
                />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="h-11 w-full rounded-[10px] border border-[#D5DFE8] bg-white pl-10 pr-11 text-sm text-[#0F1A26] placeholder-[#94A3B8] transition focus:border-[#0F5B4F] focus:outline-none focus:ring-2 focus:ring-[#0F5B4F]/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[#64748B] hover:text-[#0F1A26]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.6} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.6} />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-[10px] bg-[#0F5B4F] hover:bg-[#0B473E] active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in…
                </>
              ) : (
                <>
                  Sign in
                  <ArrowRight className="h-4 w-4" strokeWidth={1.8} />
                </>
              )}
            </button>
          </form>

          {/* Local Demo Workspaces */}
          {demoEnabled && (
            <>
              <div className="my-6 border-t border-[#E6ECF2]" />
              <div>
                <p className="text-xs font-semibold text-[#334155] mb-3">
                  Local demo workspaces
                </p>
                <div className="space-y-2.5">
                  {DEMO_ACCOUNTS.map((acct) => {
                    const Icon = acct.icon;
                    const isSelected = selectedDemo === acct.email;
                    return (
                      <button
                        key={acct.email}
                        type="button"
                        onClick={() => {
                          setEmail(acct.email);
                          setPassword("OpsPilot@2026");
                          setSelectedDemo(acct.email);
                          setError(null);
                        }}
                        className={`w-full rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5B4F]/40 ${
                          isSelected
                            ? "border-[#0F5B4F] bg-[#F0F7F5]"
                            : "border-[#E3E9F0] bg-[#F8FAFC] hover:bg-[#F0F7F5] hover:border-[#0F5B4F]/35"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EAF0F6] text-[#334155]">
                            <Icon className="h-4 w-4" strokeWidth={1.6} />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#0F1A26] truncate">
                              {acct.name}
                            </div>
                            <div className="text-[11px] font-mono text-[#64748B] truncate">
                              {acct.email}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0 space-y-0.5">
                          <span className="inline-block rounded-md bg-[#E6F6F0] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#0F5B4F]">
                            {acct.role}
                          </span>
                          <div className="text-[11px] text-[#64748B]">
                            {acct.scope}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
