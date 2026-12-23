"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Heart, MapPin, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/context/ToastContext";
import { removeWhatsAppConsent } from "@/lib/api/whatsapp";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ChurnBadge } from "@/components/ui/ChurnBadge";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { CustomerWalletTab } from "@/components/wallet/CustomerWalletTab";
import { unwrap } from "@/lib/api/client";
import { getCustomer } from "@/lib/api/customers";
import { formatDate, formatDateTime, formatINR, fullName, toNumber } from "@/lib/format";
import type { CustomerDetail } from "@/types/api";

type Order = CustomerDetail["recentOrders"][number];
const columns: ColumnDef<Order>[] = [
  { header: "Order", accessorKey: "orderNumber", cell: ({ row }) => <Link href={`/orders/${row.original.id}`} className="font-semibold text-primary hover:underline">{row.original.orderNumber}</Link> },
  { header: "Date", accessorKey: "createdAt", cell: ({ row }) => formatDate(row.original.createdAt) },
  { header: "Total", id: "total", accessorFn: (o) => toNumber(o.totalAmount), cell: ({ row }) => formatINR(row.original.totalAmount) },
  { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
];

const Stat = ({ label, value }: { label: string; value: string | number }) => <div className="card p-4"><p className="text-sm text-zinc-500">{label}</p><p className="font-display text-xl font-extrabold text-secondary">{value}</p></div>;
const Yes = ({ v }: { v: boolean }) => <StatusBadge status={v ? "ACTIVE" : "INACTIVE"} label={v ? "Opted in" : "No"} />;

export function CustomerDetailView({ id }: { id: string }) {
  const { data: c, error, isLoading, mutate } = useSWR(["customer", id], () => unwrap(getCustomer(id)), { revalidateOnFocus: false });
  const { addToast } = useToast();
  const [confirmRemove, setConfirmRemove] = useState(false);
  if (isLoading) return <Skeleton className="h-96" />;
  if (error || !c) return <p role="alert" className="text-error">{(error as Error | undefined)?.message ?? "Customer not found"}</p>;
  const ltv = toNumber(c.orderSummary.lifetimeValue);
  const aov = c.orderSummary.orderCount ? ltv / c.orderSummary.orderCount : 0;
  return (
    <>
      <PageHeader title={fullName(c) || c.email} subtitle={c.email} actions={<><StatusBadge status={c.isActive ? "ACTIVE" : "INACTIVE"} /><Button asChild size="sm"><Link href={`/customers/${id}/360`}>360 View</Link></Button></>} />
      <section className="card grid gap-3 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><p className="text-zinc-500">Phone</p><p className="font-medium">{c.phone ?? "—"}</p></div>
        <div><p className="text-zinc-500">Joined</p><p className="font-medium">{formatDate(c.createdAt)}</p></div>
        <div><p className="text-zinc-500">Marketing consent</p><Yes v={c.marketingConsent} /></div>
        <div><p className="text-zinc-500">WhatsApp Marketing</p>
          <div className="flex items-center gap-2"><StatusBadge status={c.whatsappOptIn?.optedIn ? "ACTIVE" : "INACTIVE"} label={c.whatsappOptIn?.optedIn ? "Opted In" : "Not opted in"} />
            {c.whatsappOptIn?.optedIn && <RequireRole role={["ADMIN", "MANAGER"]}><button type="button" className="text-xs font-semibold text-zinc-500 underline hover:text-error" onClick={() => setConfirmRemove(true)}>Remove consent</button></RequireRole>}</div></div>
      </section>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Total orders" value={c.orderSummary.orderCount} /><Stat label="Lifetime value" value={formatINR(ltv)} />
        <Stat label="Average order value" value={formatINR(aov)} /><Stat label="Last order" value={formatDateTime(c.orderSummary.lastOrderAt)} />
      </div>
      <Tabs defaultValue="orders" className="mt-6">
        <TabsList><TabsTrigger value="orders">Orders</TabsTrigger><TabsTrigger value="wallet">Wallet</TabsTrigger><TabsTrigger value="predictive">Predictive</TabsTrigger><TabsTrigger value="addresses">Addresses ({c.addresses.length})</TabsTrigger><TabsTrigger value="wishlist">Wishlist ({c.wishlist.length})</TabsTrigger></TabsList>
        <TabsContent value="wallet"><CustomerWalletTab id={id} /></TabsContent>
        <TabsContent value="predictive">
          <section className="card p-5" aria-label="Predictive analytics">
            {c.predictiveComputedAt ? (
              <>
                <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div><dt className="text-zinc-500">RFM segment</dt><dd className="mt-1 font-semibold text-secondary">{c.rfmSegment ?? "—"}</dd></div>
                  <div><dt className="text-zinc-500">Churn score (100 = highest risk)</dt><dd className="mt-1"><ChurnBadge score={c.churnScore} /></dd></div>
                  <div><dt className="text-zinc-500">Predicted LTV (3 years)</dt><dd className="mt-1 font-semibold text-secondary">{formatINR(c.predictedLtv ?? 0)}</dd></div>
                  <div><dt className="text-zinc-500">Recency</dt><dd className="mt-1 font-semibold text-secondary">{c.rfmRecency != null && c.rfmRecency < 9999 ? `${c.rfmRecency} days since last order` : "No orders yet"}</dd></div>
                  <div><dt className="text-zinc-500">Frequency</dt><dd className="mt-1 font-semibold text-secondary">{c.rfmFrequency ?? 0} confirmed orders</dd></div>
                  <div><dt className="text-zinc-500">Monetary</dt><dd className="mt-1 font-semibold text-secondary">{formatINR(c.rfmMonetary ?? 0)}</dd></div>
                </dl>
                <p className="mt-4 text-xs text-zinc-500">Computed {formatDateTime(c.predictiveComputedAt)}. Scores refresh nightly or from Analytics → Predictive.</p>
              </>
            ) : <EmptyState icon={TrendingUp} heading="Not scored yet" subtext="Predictive scores are computed nightly. Use “Recompute Now” under Analytics → Predictive to score now." />}
          </section>
        </TabsContent>
        <TabsContent value="orders"><DataTable columns={columns} data={c.recentOrders} getRowId={(o) => o.id} emptyTitle="No orders yet" /></TabsContent>
        <TabsContent value="addresses">
          {c.addresses.length === 0 ? <div className="card"><EmptyState icon={MapPin} heading="No saved addresses" /></div> : <ul className="grid gap-3 sm:grid-cols-2">{c.addresses.map((a) => <li key={a.id} className="card p-4 text-sm"><p className="font-semibold text-secondary">{a.firstName} {a.lastName} {a.isDefault && <span className="ml-1 rounded bg-primary/10 px-1.5 text-xs text-primary">Default</span>}</p><p>{a.addressLine1}{a.addressLine2 ? `, ${a.addressLine2}` : ""}</p><p>{a.city}, {a.state} {a.pincode}</p><p>{a.phone}</p></li>)}</ul>}
        </TabsContent>
        <TabsContent value="wishlist">
          {c.wishlist.length === 0 ? <div className="card"><EmptyState icon={Heart} heading="Wishlist is empty" /></div> : <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{c.wishlist.map((w) => <li key={w.product.id} className="card flex items-center gap-3 p-3 text-sm">{w.product.images[0] ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={w.product.images[0].url} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <div className="h-12 w-12 rounded-lg bg-zinc-100" />}<div><Link href={`/products/${w.product.id}/edit`} className="font-semibold text-secondary hover:text-primary">{w.product.name}</Link><p className="text-xs text-zinc-500">Added {formatDate(w.addedAt)}</p></div></li>)}</ul>}
        </TabsContent>
      </Tabs>
    <ConfirmDialog open={confirmRemove} onOpenChange={setConfirmRemove} destructive title="Remove WhatsApp consent?" confirmLabel="Remove consent"
        description="This customer will stop receiving WhatsApp marketing messages. The change is recorded, and only the customer can opt in again."
        onConfirm={async () => { const r = await removeWhatsAppConsent(id); if (r.error) { addToast(r.error.message, "error"); return; } addToast("WhatsApp consent removed", "success"); await mutate(); }} />
    </>
  );
}
