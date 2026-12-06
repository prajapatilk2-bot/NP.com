"use client";

import { AlertTriangle } from "lucide-react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { listNdr, ndrReattempt, ndrRto } from "@/lib/api/shipping";
import { CardsSkeleton, daysSince, useRun } from "./common";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

export function NdrQueue() {
  const { data, isLoading, error, mutate } = useSWR("shipping-ndr", () => unwrap(listNdr()), { refreshInterval: 30_000 });
  const { run, busy } = useRun(() => mutate());
  const [rto, setRto] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader title="Non-delivery reports" subtitle="Failed delivery attempts. Customers are messaged on WhatsApp; no reply in 36 hours sends the parcel back." />
      {error && <p role="alert" className="rounded-lg bg-error/10 p-3 text-sm text-error">{(error as Error).message}</p>}
      {isLoading ? <CardsSkeleton /> : !data?.length ? <EmptyState icon={AlertTriangle} heading="No open NDRs" subtext="Failed deliveries will appear here." /> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.map((n) => (
            <article key={n.id} className="card space-y-3 p-4">
              <header className="flex items-start justify-between"><div><p className="font-display text-lg font-bold">{n.shipment.order.orderNumber}</p><p className="font-mono text-xs text-zinc-500">{n.shipment.courierName ?? "Courier"} · {n.shipment.awb ?? "no AWB"}</p></div><span className="rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold text-amber-800">{daysSince(n.createdAt)}d open</span></header>
              <p className="text-sm"><span className="text-zinc-500">Reason: </span>{n.reason}</p>
              <p className="text-sm text-zinc-600">Attempts: <b>{n.attempts}</b> · Customer notified: {n.customerNotifiedAt ? formatDateTime(n.customerNotifiedAt) : "not yet"}</p>
              <RequireRole role={WRITE_ROLES}>
                <div className="flex gap-2">
                  <Button size="sm" disabled={!!busy} loading={busy === `r${n.id}`} onClick={() => run(`r${n.id}`, () => ndrReattempt(n.id), "Re-attempt requested")}>Request Reattempt</Button>
                  <Button size="sm" variant="danger" disabled={!!busy} onClick={() => setRto(n.id)}>Mark as RTO</Button>
                </div>
              </RequireRole>
            </article>
          ))}
        </div>
      )}
      <ConfirmDialog open={!!rto} onOpenChange={(o) => !o && setRto(null)} title="Return this parcel?" destructive confirmLabel="Mark as RTO" description="The shipment moves to RTO and the customer is told the order is being returned." onConfirm={async () => { if (rto) await run("rto", () => ndrRto(rto), "Marked as RTO"); setRto(null); }} />
    </div>
  );
}
