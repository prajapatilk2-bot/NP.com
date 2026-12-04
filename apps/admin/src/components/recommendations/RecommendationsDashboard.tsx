"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Clock, Database, MousePointerClick, TrendingUp } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatCard } from "@/components/ui/StatCard";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { getRecoSettings, getRecoStats, recomputeReco, updateRecoSettings, type RecoSettings, type RecoStats } from "@/lib/api/recommendations";
import { formatDateTime, statusLabel } from "@/lib/format";

const TOGGLES: { key: keyof RecoSettings; label: string; hint: string }[] = [
  { key: "recommendations.show_on_pdp", label: "Show on product pages", hint: "“Customers also bought” and “You may also like”." },
  { key: "recommendations.show_on_cart", label: "Show on cart", hint: "“Complete your order”." },
  { key: "recommendations.show_on_homepage", label: "Show on homepage", hint: "“For you” and “Trending now”." },
  { key: "recommendations.show_post_purchase", label: "Show after purchase", hint: "On the order confirmation page." },
];
type AlgoRow = RecoStats["algorithms"][number];
type TrendRow = RecoStats["topTrending"][number];
const algoCols: ColumnDef<AlgoRow>[] = [
  { header: "Algorithm", accessorKey: "algorithm", cell: ({ row }) => statusLabel(row.original.algorithm) },
  { header: "Score records", accessorKey: "records" },
  { header: "Avg score", accessorKey: "avgScore" },
];
const trendCols: ColumnDef<TrendRow>[] = [
  { header: "Product", accessorKey: "name", cell: ({ row }) => <span className="flex items-center gap-3">{row.original.image ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={row.original.image} alt="" className="h-10 w-10 rounded object-cover" /> : <span className="h-10 w-10 rounded bg-zinc-100" />}<span className="font-semibold text-secondary">{row.original.name}</span></span> },
  { header: "Trending score", accessorKey: "score" },
];

export function RecommendationsDashboard() {
  const { addToast } = useToast();
  const stats = useSWR("reco-stats", () => unwrap(getRecoStats()), { revalidateOnFocus: false });
  const settings = useSWR("reco-settings", () => unwrap(getRecoSettings()), { revalidateOnFocus: false });
  const [queuing, setQueuing] = useState(false);
  const [queued, setQueued] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);

  const recompute = async () => {
    setQueuing(true); setQueued(false);
    const r = await recomputeReco();
    setQueuing(false);
    if (r.error || !r.data?.queued) { addToast(r.error?.message ?? "Couldn’t queue the job — is Redis running?", "error"); return; }
    setQueued(true);
    setTimeout(() => void stats.mutate(), 5000); // pick up the new timestamp once the job has had time to finish
  };

  // Live save: flip immediately, persist, roll back on failure.
  const toggle = async (key: keyof RecoSettings, value: boolean) => {
    const prev = settings.data;
    if (!prev) return;
    setSaving(key);
    await settings.mutate({ ...prev, [key]: value }, { revalidate: false });
    const r = await updateRecoSettings({ [key]: value });
    setSaving(null);
    if (r.error) { await settings.mutate(prev, { revalidate: false }); addToast(r.error.message, "error"); return; }
    await settings.mutate(r.data, { revalidate: false });
    addToast("Saved", "success");
  };

  const s = stats.data;
  return (
    <>
      <PageHeader title="Recommendations" subtitle="Scores are computed from orders, product views and carts. They refresh nightly and on demand."
        actions={<RequireRole role={["ADMIN", "MANAGER"]}><div className="flex items-center gap-3">{queued && <span role="status" className="text-sm font-semibold text-green-700">Queued — refreshing shortly</span>}<Button loading={queuing} disabled={queuing} onClick={() => void recompute()}>Recompute Now</Button></div></RequireRole>} />
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Clock} label="Last computed" value={s?.lastComputedAt ? formatDateTime(s.lastComputedAt) : "Never"} loading={stats.isLoading} />
        <StatCard icon={Database} label="Score records" value={s?.totalScoreRecords ?? 0} loading={stats.isLoading} />
        <StatCard icon={MousePointerClick} label="Clicks (7d)" value={s?.clicksLast7Days ?? 0} loading={stats.isLoading} />
        <StatCard icon={TrendingUp} label="Click → purchase rate" value={`${s?.conversionRate ?? 0}%`} loading={stats.isLoading} />
      </div>
      {stats.error && <p role="alert" className="mb-4 text-error">{(stats.error as Error).message}</p>}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <section className="card p-5">
            <h2 className="mb-3 font-display text-lg font-bold">Where recommendations appear</h2>
            {settings.isLoading ? <Skeleton className="h-40" /> : settings.error || !settings.data ? <p role="alert" className="text-error">Couldn’t load settings</p> : (
              <ul className="divide-y divide-zinc-100">
                {TOGGLES.map((t) => (
                  <li key={t.key} className="flex items-center justify-between gap-4 py-3">
                    <div><p className="font-semibold text-secondary">{t.label}</p><p className="text-sm text-zinc-500">{t.hint}</p></div>
                    <RequireRole role={["ADMIN", "MANAGER"]} fallback={<span className="text-sm text-zinc-500">{settings.data![t.key] ? "On" : "Off"}</span>}>
                      <Switch label={t.label} checked={settings.data![t.key] as boolean} disabled={saving === t.key} onCheckedChange={(v) => void toggle(t.key, v)} />
                    </RequireRole>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section><h2 className="mb-2 font-display text-lg font-bold">Algorithm breakdown</h2>
            <DataTable columns={algoCols} data={s?.algorithms ?? []} loading={stats.isLoading} getRowId={(a) => a.algorithm} emptyTitle="No scores yet" emptyText="Run “Recompute Now” once there are orders and product views." /></section>
        </div>
        <section><h2 className="mb-2 font-display text-lg font-bold">Top 10 trending</h2>
          <DataTable columns={trendCols} data={s?.topTrending ?? []} loading={stats.isLoading} getRowId={(t) => t.id} emptyTitle="Nothing trending yet" emptyText="Trending ranks products by views, add-to-carts and purchases over the last 7 days." /></section>
      </div>
    </>
  );
}
