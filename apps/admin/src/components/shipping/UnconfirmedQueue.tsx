"use client";

import { Phone } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { formatDateTime, formatINR } from "@/lib/format";
import { cancelUnconfirmed, confirmUnconfirmed, listUnconfirmed, type Unconfirmed } from "@/lib/api/shipping";
import { CardsSkeleton, customerOf, phoneOf, useRun } from "./common";

export function UnconfirmedQueue() {
  const { data, isLoading, error, mutate } = useSWR("shipping-unconfirmed", () => unwrap(listUnconfirmed()), { refreshInterval: 30_000 });
  const { run, busy } = useRun(() => mutate());
  const [ask, setAsk] = useState<{ row: Unconfirmed; kind: "confirm" | "cancel" } | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader title="Unconfirmed COD orders" subtitle="Customers who did not confirm on WhatsApp in time, or declined. Stock stays reserved until you act." />
      {error && <p role="alert" className="rounded-lg bg-error/10 p-3 text-sm text-error">{(error as Error).message}</p>}
      {isLoading ? <CardsSkeleton /> : !data?.length ? <EmptyState icon={Phone} heading="Nothing to follow up" subtext="Expired or declined COD confirmations appear here." /> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.map((u) => {
            const phone = phoneOf({ shippingAddress: u.order.shippingAddress, customer: u.order.customer, guestPhone: u.order.guestPhone }) || u.phone;
            return (
              <article key={u.id} className="card space-y-2 p-4">
                <header className="flex items-start justify-between"><div><p className="font-display text-lg font-bold">{u.order.orderNumber}</p><p className="text-sm text-zinc-500">{customerOf({ shippingAddress: u.order.shippingAddress, customer: u.order.customer })} · {formatINR(u.order.totalAmount)}</p></div><StatusBadge status={u.status === "EXPIRED" ? "PENDING" : "CANCELLED"} label={u.status === "EXPIRED" ? "Expired" : "Rejected"} /></header>
                <p className="text-xs text-zinc-500">Asked {formatDateTime(u.sentAt)} · order is {u.order.status.toLowerCase()}</p>
                <div className="flex flex-wrap gap-2">
                  {phone && <Button asChild variant="outline" size="sm"><a href={`tel:${phone}`}><Phone className="h-4 w-4" aria-hidden />Call Customer</a></Button>}
                  <RequireRole role={WRITE_ROLES}>
                    {u.actionable && <>
                      <Button size="sm" disabled={!!busy} onClick={() => setAsk({ row: u, kind: "confirm" })}>Manually Confirm</Button>
                      <Button size="sm" variant="danger" disabled={!!busy} onClick={() => setAsk({ row: u, kind: "cancel" })}>Cancel Order</Button>
                    </>}
                  </RequireRole>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <ConfirmDialog open={!!ask} onOpenChange={(o) => !o && setAsk(null)} destructive={ask?.kind === "cancel"} confirmLabel={ask?.kind === "cancel" ? "Cancel order" : "Confirm order"}
        title={ask?.kind === "cancel" ? "Cancel this order?" : "Confirm this order?"}
        description={ask?.kind === "cancel" ? `Order ${ask?.row.order.orderNumber} is cancelled, its stock released and the customer notified.` : `Order ${ask?.row.order.orderNumber} is confirmed without the customer's reply (e.g. after a phone call) and enters shipping.`}
        onConfirm={async () => { if (ask) await run("act", () => (ask.kind === "cancel" ? cancelUnconfirmed(ask.row.orderId) : confirmUnconfirmed(ask.row.orderId)), ask.kind === "cancel" ? "Order cancelled" : "Order confirmed"); setAsk(null); }} />
    </div>
  );
}
