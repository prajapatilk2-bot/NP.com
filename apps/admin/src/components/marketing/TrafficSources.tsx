"use client";

import useSWR from "swr";
import { Skeleton } from "@/components/ui/Skeleton";
import { unwrap } from "@/lib/api/client";
import { getUtmReport } from "@/lib/api/marketing";
import { formatINR } from "@/lib/format";

/** Order-level UTM attribution (30 days). Uses only UTM params captured from landing URLs. */
export function TrafficSources() {
  const { data, isLoading, error } = useSWR("utm-report", () => unwrap(getUtmReport()), { revalidateOnFocus: false });
  return (
    <section className="mt-6" aria-labelledby="traffic-sources-h">
      <h2 id="traffic-sources-h" className="mb-3 font-display text-lg font-bold text-secondary">Traffic Sources <span className="text-sm font-normal text-zinc-500">· orders by UTM, last 30 days</span></h2>
      {error && <p role="alert" className="text-sm text-error">{(error as Error).message}</p>}
      {isLoading ? <Skeleton className="h-48 w-full" /> : data && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="card p-4">
            <h3 className="mb-2 text-sm font-semibold">Top sources (by orders)</h3>
            {data.topSources.length === 0 ? <p className="text-sm text-zinc-500">No UTM-tagged orders yet.</p> : (
              <table className="w-full text-sm"><thead className="text-left text-xs text-zinc-500"><tr><th>Source</th><th className="text-right">Orders</th><th className="text-right">Revenue</th></tr></thead>
                <tbody>{data.topSources.map((s) => <tr key={s.source} className="border-t border-zinc-100"><td className="py-1.5">{s.source}</td><td className="text-right">{s.orders}</td><td className="text-right">{formatINR(s.revenue)}</td></tr>)}</tbody></table>
            )}
          </div>
          <div className="card p-4">
            <h3 className="mb-2 text-sm font-semibold">Top campaigns (by revenue)</h3>
            {data.topCampaigns.length === 0 ? <p className="text-sm text-zinc-500">No campaign-tagged orders yet.</p> : (
              <table className="w-full text-sm"><thead className="text-left text-xs text-zinc-500"><tr><th>Campaign</th><th className="text-right">Orders</th><th className="text-right">Revenue</th></tr></thead>
                <tbody>{data.topCampaigns.map((s) => <tr key={s.campaign} className="border-t border-zinc-100"><td className="py-1.5">{s.campaign}</td><td className="text-right">{s.orders}</td><td className="text-right">{formatINR(s.revenue)}</td></tr>)}</tbody></table>
            )}
          </div>
          <div className="card p-4">
            <h3 className="mb-2 text-sm font-semibold">Organic vs paid</h3>
            <dl className="space-y-3 text-sm">
              {(["organic", "paid"] as const).map((k) => (
                <div key={k} className="flex items-baseline justify-between rounded-lg bg-zinc-50 p-3"><dt className="font-medium capitalize">{k}</dt><dd className="text-right"><span className="font-display text-lg font-extrabold">{data.organicVsPaid[k].orders}</span> orders<br /><span className="text-xs text-zinc-500">{formatINR(data.organicVsPaid[k].revenue)}</span></dd></div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-zinc-500">Paid = utm_medium of cpc, ppc, paid, paid_social, cpm, display, retargeting. Everything else counts as organic.</p>
          </div>
        </div>
      )}
    </section>
  );
}
