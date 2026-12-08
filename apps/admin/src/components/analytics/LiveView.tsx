"use client";

import { Activity, FileText, Percent, Smartphone } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import useSWR from "swr";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatCard } from "@/components/ui/StatCard";
import { getLiveVisitors, type LiveSession } from "@/lib/api/analytics";
import { unwrap } from "@/lib/api/client";

const Panel = ({ title, children }: { title?: string; children: ReactNode }) => <section className="card p-4">{title && <h2 className="mb-3 font-display font-bold text-secondary">{title}</h2>}{children}</section>;
const Empty = ({ text }: { text: string }) => <p className="py-10 text-center text-sm text-zinc-500">{text}</p>;

const sourceOf = (s: LiveSession) => s.utmSource || (s.referrer ? "Referral" : "Direct");
const pageOf = (s: LiveSession) => s.currentPage || "(home)";
const ago = (iso: string) => {
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  return sec < 60 ? "just now" : `${Math.floor(sec / 60)}m ago`;
};
function tally(items: string[], top: number) {
  const m = new Map<string, number>();
  items.forEach((k) => m.set(k, (m.get(k) ?? 0) + 1));
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, top);
}

function Bars({ rows, total }: { rows: [string, number][]; total: number }) {
  if (!rows.length) return <Empty text="No active visitors" />;
  return (
    <ul className="space-y-2">
      {rows.map(([k, n]) => (
        <li key={k} className="text-sm">
          <div className="flex justify-between"><span className="truncate pr-2" title={k}>{k}</span><span className="font-semibold">{n}</span></div>
          <div className="mt-1 h-1.5 rounded bg-zinc-100"><div className="h-1.5 rounded" style={{ width: `${Math.round((n / Math.max(total, 1)) * 100)}%`, background: "#FF6B00" }} /></div>
        </li>
      ))}
    </ul>
  );
}

export function LiveView() {
  const { data, error, isLoading } = useSWR("an-live", () => unwrap(getLiveVisitors()), { refreshInterval: 5000, revalidateOnFocus: true });
  const sessions = data?.sessions ?? [];
  const stats = useMemo(() => {
    const n = sessions.length;
    const mobile = sessions.filter((s) => s.deviceType === "mobile").length;
    const conv = sessions.filter((s) => s.isConverted).length;
    return {
      n,
      top: tally(sessions.map(pageOf), 8),
      sources: tally(sessions.map(sourceOf), 6),
      topPage: tally(sessions.map(pageOf), 1)[0]?.[0] ?? "—",
      mobilePct: n ? Math.round((mobile / n) * 100) : 0,
      convPct: n ? Math.round((conv / n) * 100) : 0,
      recent: [...sessions].sort((a, b) => +new Date(b.lastSeenAt) - +new Date(a.lastSeenAt)).slice(0, 20),
    };
  }, [sessions]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Live Visitors"
        subtitle="Sessions active in the last 5 minutes · refreshes every 5 seconds"
        actions={<span className="flex items-center gap-2 text-sm text-zinc-500"><span className="h-3 w-3 animate-pulse rounded-full bg-green-500" aria-hidden />Live</span>}
      />
      {error && <p role="alert" className="text-sm text-error">{(error as Error).message}</p>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Activity} label="Active right now" value={String(data?.count ?? stats.n)} loading={isLoading} />
        <StatCard icon={FileText} label="Top page" value={stats.topPage} loading={isLoading} />
        <StatCard icon={Smartphone} label="Mobile" value={`${stats.mobilePct}%`} loading={isLoading} />
        <StatCard icon={Percent} label="Conversion" value={`${stats.convPct}%`} loading={isLoading} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Active Pages">{isLoading ? <Skeleton className="h-40" /> : <Bars rows={stats.top} total={stats.n} />}</Panel>
        <Panel title="Traffic Sources">{isLoading ? <Skeleton className="h-40" /> : <Bars rows={stats.sources} total={stats.n} />}</Panel>
      </div>
      <Panel title="Sessions">
        {isLoading ? <Skeleton className="h-48" /> : !stats.recent.length ? <Empty text="No active visitors" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-zinc-500"><tr><th className="py-2 pr-3">Page</th><th className="pr-3">Visitor</th><th className="pr-3">Device</th><th className="pr-3">Source</th><th className="pr-3">Page views</th><th>Last seen</th></tr></thead>
              <tbody>
                {stats.recent.map((s) => (
                  <tr key={s.sessionId} className="border-t border-zinc-100">
                    <td className="max-w-[220px] truncate py-2 pr-3" title={pageOf(s)}>{pageOf(s)}</td>
                    <td className="pr-3">{s.customer ? `${s.customer.firstName} ${s.customer.lastName}`.trim() : "Anonymous"}</td>
                    <td className="pr-3 capitalize">{s.deviceType ?? "—"}</td>
                    <td className="pr-3">{sourceOf(s)}</td>
                    <td className="pr-3">{s.pageCount}</td>
                    <td className="text-zinc-500">{ago(s.lastSeenAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
