"use client";

import { ArrowDown, ArrowUp, Info, RefreshCw } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import useSWR from "swr";
import { RoasAlerts } from "@/components/analytics/RoasAlerts";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { getRoas, getRoasCampaigns, getSpendBreakdown, ROAS_PLATFORMS, syncRoas, type Agg, type CampaignSort, type GroupBy } from "@/lib/api/roas";
import { formatDateTime, formatINR } from "@/lib/format";

const ORANGE = "#FF6B00", NAVY = "#1A1A2E";
const PLATFORM_COLOR: Record<string, string> = { META: "#3B82F6", GOOGLE: "#10B981", TIKTOK: NAVY, PINTEREST: "#EC4899" };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const ago = (n: number) => iso(new Date(Date.now() - n * 86_400_000));
const x = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(2)}x`);
const pct = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(1)}%`);
const rupees = (v: number | null | undefined) => (v == null ? "—" : formatINR(v));

interface Tile { key: string; label: string; tip: string; get: (a: Agg) => number | null; fmt: (v: number | null) => string; lowerIsBetter?: boolean }
const TILES: Tile[] = [
  { key: "roas", label: "ROAS", tip: "Return on ad spend: attributed revenue ÷ ad spend. 3x means ₹3 of revenue for every ₹1 spent.", get: (a) => a.roas, fmt: x },
  { key: "roi", label: "ROI", tip: "Return on investment: (gross profit − ad spend) ÷ ad spend, as a percentage. Gross profit = revenue − product cost − shipping − refunds.", get: (a) => a.roi * 100, fmt: pct },
  { key: "cpa", label: "CPA", tip: "Cost per acquisition: ad spend ÷ attributed orders.", get: (a) => a.cpa, fmt: rupees, lowerIsBetter: true },
  { key: "iroas", label: "iROAS", tip: "Incremental ROAS: revenue the ads added beyond what the same visitors would likely have spent anyway (estimated from your organic conversion rate), ÷ ad spend. Blank when there isn't enough organic traffic to estimate.", get: (a) => a.iroas, fmt: x },
  { key: "acos", label: "ACoS", tip: "Advertising cost of sales: ad spend ÷ attributed revenue, as a percentage. Lower is better.", get: (a) => a.acos, fmt: pct, lowerIsBetter: true },
  { key: "mer", label: "MER", tip: "Marketing efficiency ratio: total store revenue (all orders, attributed or not) ÷ total ad spend. Always across all platforms.", get: (a) => a.mer, fmt: x },
  { key: "poas", label: "PoAS", tip: "Profit on ad spend: gross profit ÷ ad spend. Above 1x means the ads paid for themselves in profit.", get: (a) => a.poas, fmt: x },
];

const Panel = ({ title, children }: { title: string; children: ReactNode }) => <section className="card p-4"><h2 className="mb-3 font-display font-bold text-secondary">{title}</h2>{children}</section>;

function KpiTile({ t, cur, prev, spark, loading }: { t: Tile; cur?: Agg; prev?: Agg; spark: (number | null)[]; loading: boolean }) {
  const v = cur ? t.get(cur) : null, p = prev ? t.get(prev) : null;
  const change = v != null && p != null && p !== 0 ? ((v - p) / Math.abs(p)) * 100 : null;
  const good = change == null ? true : t.lowerIsBetter ? change <= 0 : change >= 0;
  const data = spark.map((s, i) => ({ i, v: s ?? 0 }));
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1 text-sm font-semibold text-zinc-500">{t.label}
          <span title={t.tip} aria-label={`${t.label}: ${t.tip}`} role="img" tabIndex={0} className="cursor-help text-zinc-400"><Info className="h-3.5 w-3.5" aria-hidden /></span>
        </span>
        {change != null && <span className={`flex items-center text-xs font-semibold ${good ? "text-success" : "text-error"}`}>{change >= 0 ? <ArrowUp className="h-3 w-3" aria-label="up" /> : <ArrowDown className="h-3 w-3" aria-label="down" />}{Math.abs(change).toFixed(1)}%</span>}
      </div>
      {loading ? <Skeleton className="mt-2 h-8 w-24" /> : <p className="mt-1 font-display text-2xl font-extrabold text-secondary">{t.fmt(v)}</p>}
      <p className="text-[11px] text-zinc-400">vs previous period</p>
      {data.length > 1 && <div className="mt-1 h-10" aria-hidden><ResponsiveContainer width="100%" height="100%"><AreaChart data={data}><Area type="monotone" dataKey="v" stroke={ORANGE} fill="#FF6B0022" strokeWidth={2} isAnimationActive={false} /></AreaChart></ResponsiveContainer></div>}
    </div>
  );
}

function Campaigns({ from, to, platform, onSync, syncing }: { from: string; to: string; platform: string; onSync: () => void; syncing: boolean }) {
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<CampaignSort>("spend");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const { data, error, isLoading } = useSWR(["roas-campaigns", from, to, platform, page, sortBy, dir], () => unwrap(getRoasCampaigns({ from, to, platform: platform || undefined, page, limit: 20, sortBy, dir })), { revalidateOnFocus: false });
  const sort = (k: CampaignSort) => { if (k === sortBy) setDir(dir === "desc" ? "asc" : "desc"); else { setSortBy(k); setDir("desc"); } setPage(1); };
  const Th = ({ k, children, right }: { k: CampaignSort; children: ReactNode; right?: boolean }) => (
    <th scope="col" aria-sort={sortBy === k ? (dir === "desc" ? "descending" : "ascending") : "none"} className={`px-3 py-2 ${right ? "text-right" : "text-left"}`}>
      <button type="button" onClick={() => sort(k)} className="font-semibold hover:text-primary">{children}{sortBy === k ? (dir === "desc" ? " ↓" : " ↑") : ""}</button>
    </th>
  );
  return (
    <Panel title="Campaigns">
      {error ? <p role="alert" className="text-sm text-error">{(error as Error).message}</p> : null}
      {isLoading ? <Skeleton className="h-40" /> : !data?.data.length ? (
        <div className="py-10 text-center"><p className="text-sm text-zinc-500">No campaign data for this period.</p><Button className="mt-3" variant="outline" onClick={onSync} loading={syncing}>Sync</Button></div>
      ) : (
        <>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500"><tr><Th k="name">Campaign</Th><th scope="col" className="px-3 py-2 text-left font-semibold">Platform</th><Th k="spend" right>Spend</Th><Th k="revenue" right>Revenue</Th><Th k="roas" right>ROAS</Th><Th k="poas" right>PoAS</Th><Th k="cpa" right>CPA</Th><Th k="orders" right>Orders</Th></tr></thead>
            <tbody>{data.data.map((c) => (
              <tr key={`${c.platform}${c.campaignId}`} className="border-b border-zinc-100">
                <td className="max-w-[260px] truncate px-3 py-2 font-medium text-secondary" title={c.name}>{c.name}</td>
                <td className="px-3 py-2"><span className="rounded-full px-2 py-0.5 text-xs font-semibold text-white" style={{ background: PLATFORM_COLOR[c.platform] }}>{c.platform}</span></td>
                <td className="px-3 py-2 text-right">{formatINR(c.spend)}</td><td className="px-3 py-2 text-right">{formatINR(c.revenue)}</td>
                <td className="px-3 py-2 text-right">{x(c.roas)}</td><td className="px-3 py-2 text-right">{x(c.poas)}</td><td className="px-3 py-2 text-right">{formatINR(c.cpa)}</td><td className="px-3 py-2 text-right">{c.orders}</td>
              </tr>))}</tbody>
          </table></div>
          <div className="mt-3 flex items-center justify-between text-sm text-zinc-500">
            <span>{data.total} campaign{data.total === 1 ? "" : "s"} · page {data.page} of {data.totalPages}</span>
            <div className="flex gap-2"><Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button variant="outline" size="sm" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Next</Button></div>
          </div>
          <p className="mt-2 text-xs text-zinc-400">Revenue is attributed to a campaign through its linked platform campaign id (AdCampaign.externalIds) or a matching utm_campaign. Campaigns without that link show spend but no revenue.</p>
        </>
      )}
    </Panel>
  );
}

function Dashboard() {
  const { addToast } = useToast();
  const [preset, setPreset] = useState("30");
  const [custom, setCustom] = useState({ from: ago(29), to: ago(0) });
  const [platform, setPlatform] = useState("");
  const [groupBy, setGroupBy] = useState<GroupBy>("day");
  const [syncing, setSyncing] = useState(false);
  const range = preset === "custom" ? custom : { from: ago(Number(preset) - 1), to: ago(0) };
  const valid = range.from && range.to && range.from <= range.to;

  const roas = useSWR(valid ? ["roas", range.from, range.to, platform, groupBy] : null, () => unwrap(getRoas({ ...range, platform: platform || undefined, groupBy })), { revalidateOnFocus: false });
  const spend = useSWR(valid ? ["roas-spend", range.from, range.to] : null, () => unwrap(getSpendBreakdown(range)), { revalidateOnFocus: false });
  const d = roas.data;
  const series = useMemo(() => (d?.rows ?? []).map((r) => ({ ...r, date: r.date.slice(5), roi: r.roi * 100 })), [d]);
  const stack = useMemo(() => (spend.data ?? []).map((r) => ({ ...r, date: r.date.slice(5) })), [spend.data]);

  const sync = async () => {
    setSyncing(true);
    const r = await syncRoas();
    setSyncing(false);
    if (r.error) return addToast(r.error.message, "error");
    const failed = r.data.platforms.filter((p) => !p.ok), done = r.data.platforms.filter((p) => p.ok && p.status === "ok");
    if (r.data.locked) addToast("A sync for that day is already running.", "info");
    else if (failed.length) addToast(`Synced ${done.length} platform(s); failed: ${failed.map((p) => p.platform).join(", ")}`, "error");
    else addToast(done.length ? `Synced ${r.data.date}: ${done.map((p) => `${p.platform} ${p.rows}`).join(", ")}` : `Metrics recomputed for ${r.data.date}. No ad platform is configured for spend sync.`, "success");
    void roas.mutate(); void spend.mutate();
  };

  const err = roas.error ?? spend.error;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-40"><Select label="Period" value={preset} onChange={(e) => setPreset(e.target.value)}><option value="7">Last 7 days</option><option value="14">Last 14 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="custom">Custom</option></Select></div>
        {preset === "custom" && (
          <>
            <label className="text-xs font-medium text-zinc-500">From<input type="date" className="mt-1 block h-10 rounded-lg border border-zinc-300 px-2 text-sm" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></label>
            <label className="text-xs font-medium text-zinc-500">To<input type="date" className="mt-1 block h-10 rounded-lg border border-zinc-300 px-2 text-sm" value={custom.to} min={custom.from} max={ago(0)} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></label>
          </>
        )}
        <div className="w-40"><Select label="Platform" value={platform} onChange={(e) => setPlatform(e.target.value)}><option value="">All platforms</option>{ROAS_PLATFORMS.map((p) => <option key={p} value={p}>{p[0]}{p.slice(1).toLowerCase()}</option>)}</Select></div>
        <div className="w-32"><Select label="Group by" value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)}><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></Select></div>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-xs text-zinc-500">{d?.lastSyncedAt ? `Last synced ${formatDateTime(d.lastSyncedAt)}` : "Never synced"}</span>
          <Button onClick={sync} loading={syncing}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Sync now</Button>
        </div>
      </div>
      {!valid && <p role="alert" className="mb-3 text-sm text-error">Pick a valid date range.</p>}
      {err ? <p role="alert" className="mb-3 text-sm text-error">{(err as Error).message}</p> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {TILES.map((t) => <KpiTile key={t.key} t={t} cur={d?.summary} prev={d?.previous} loading={roas.isLoading} spark={(d?.sparklines ?? []).map((s) => t.get(s))} />)}
      </div>
      {platform && <p className="mt-2 text-xs text-zinc-400">MER is always all-platform; the other tiles are filtered to {platform.toLowerCase()}.</p>}

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Panel title="ROAS & PoAS over time">{roas.isLoading ? <Skeleton className="h-64" /> : <div className="h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={series}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} /><Tooltip formatter={(v) => `${Number(v).toFixed(2)}x`} /><Legend /><Line type="monotone" dataKey="roas" name="ROAS" stroke={ORANGE} strokeWidth={2} dot={false} /><Line type="monotone" dataKey="poas" name="PoAS" stroke={NAVY} strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>}</Panel>
        <Panel title="Ad spend by platform">{spend.isLoading ? <Skeleton className="h-64" /> : <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={stack}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} /><Tooltip formatter={(v) => formatINR(Number(v))} /><Legend />{ROAS_PLATFORMS.map((p) => <Bar key={p} dataKey={p} name={p[0] + p.slice(1).toLowerCase()} stackId="s" fill={PLATFORM_COLOR[p]} />)}</BarChart></ResponsiveContainer></div>}</Panel>
        <Panel title="CPA over time">{roas.isLoading ? <Skeleton className="h-64" /> : <div className="h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={series}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} /><Tooltip formatter={(v) => formatINR(Number(v))} /><Line type="monotone" dataKey="cpa" name="CPA" stroke={ORANGE} strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>}</Panel>
        <Panel title="MER (all platforms)">{roas.isLoading ? <Skeleton className="h-64" /> : <div className="h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={series}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} /><Tooltip formatter={(v) => `${Number(v).toFixed(2)}x`} /><Line type="monotone" dataKey="mer" name="MER" stroke={NAVY} strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div>}</Panel>
      </div>

      <div className="mt-6">{valid && <Campaigns from={range.from} to={range.to} platform={platform} onSync={sync} syncing={syncing} />}</div>
    </>
  );
}

export function RoasView() {
  return (
    <div>
      <PageHeader title="ROAS & ROI" subtitle="Return on ad spend, profit on ad spend and marketing efficiency across Meta, Google, TikTok and Pinterest." />
      <Tabs defaultValue="metrics">
        <TabsList><TabsTrigger value="metrics">Metrics</TabsTrigger><TabsTrigger value="alerts">Alert rules</TabsTrigger></TabsList>
        <TabsContent value="metrics"><Dashboard /></TabsContent>
        <TabsContent value="alerts"><RoasAlerts /></TabsContent>
      </Tabs>
    </div>
  );
}
