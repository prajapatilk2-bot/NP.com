"use client";

import { Eye, MousePointerClick, Percent, ShoppingBag, TrendingUp, Wallet } from "lucide-react";
import { StatCard } from "@/components/ui/StatCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { cn } from "@/lib/cn";
import { formatINR } from "@/lib/format";
import { MIN_IMPRESSIONS } from "@/lib/constants";
import type { AdPlatform, Performance } from "@/lib/api/advertising";

const PL: Record<AdPlatform, { label: string; cls: string }> = {
  META: { label: "Meta", cls: "bg-blue-100 text-blue-700" }, GOOGLE: { label: "Google", cls: "bg-red-100 text-red-700" }, TIKTOK: { label: "TikTok", cls: "bg-zinc-800 text-white" }, PINTEREST: { label: "Pinterest", cls: "bg-rose-100 text-rose-700" },
  WHATSAPP: { label: "WhatsApp", cls: "bg-green-100 text-green-700" }, EMAIL: { label: "Email", cls: "bg-amber-100 text-amber-700" }, SMS: { label: "SMS", cls: "bg-purple-100 text-purple-700" }, INTERNAL: { label: "Site", cls: "bg-orange-100 text-orange-700" },
};
export const platformLabel = (p: AdPlatform) => PL[p].label;

export function PlatformIcons({ platforms }: { platforms: AdPlatform[] }) {
  if (!platforms.length) return <span className="text-zinc-400">—</span>;
  return <div className="flex flex-wrap gap-1">{platforms.map((p) => <span key={p} title={PL[p].label} className={cn("inline-flex h-6 items-center justify-center rounded px-2 text-[11px] font-semibold", PL[p].cls)}>{PL[p].label}</span>)}</div>;
}

export const TypeBadge = ({ type }: { type: string }) => <span className="inline-flex rounded-full bg-secondary/10 px-2.5 py-0.5 text-xs font-semibold text-secondary">{type.charAt(0) + type.slice(1).toLowerCase().replace(/_/g, " ")}</span>;
export { StatusBadge };

/** Rates are shown only when the server says there is enough data; otherwise "No data" — never a made-up number. */
export const ctrText = (p: Performance) => (p.hasData ? `${p.ctr.toFixed(2)}%` : "No data");
export const roasText = (p: Performance) => (p.roas == null ? "No data" : `${p.roas.toFixed(2)}x`);

export function PerformanceCards({ perf, loading }: { perf?: Performance; loading?: boolean }) {
  const p = perf;
  return (
    <div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <StatCard icon={Eye} label="Impressions" value={p ? p.impressions.toLocaleString("en-IN") : "—"} loading={loading} />
        <StatCard icon={MousePointerClick} label="Clicks" value={p ? p.clicks.toLocaleString("en-IN") : "—"} loading={loading} />
        <StatCard icon={Percent} label="CTR" value={p ? ctrText(p) : "—"} loading={loading} />
        <StatCard icon={ShoppingBag} label="Conversions" value={p ? p.conversions.toLocaleString("en-IN") : "—"} loading={loading} />
        <StatCard icon={Wallet} label="Revenue" value={p ? formatINR(p.revenue) : "—"} loading={loading} />
        <StatCard icon={TrendingUp} label="ROAS" value={p ? roasText(p) : "—"} loading={loading} />
      </div>
      {p && !p.hasData && <p className="mt-2 text-xs text-zinc-500">Insufficient data (&lt; {MIN_IMPRESSIONS} impressions) — rates are hidden until there is enough traffic. ROAS also needs recorded ad spend.</p>}
    </div>
  );
}

export const budgetText = (v: string | null) => (v == null ? "—" : formatINR(v));
