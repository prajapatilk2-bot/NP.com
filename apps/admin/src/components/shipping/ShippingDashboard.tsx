"use client";

import { AlertTriangle, Boxes, CheckCircle2, PackageCheck, PackageX, Phone, RotateCcw, Settings2, Truck } from "lucide-react";
import Link from "next/link";
import useSWR from "swr";
import { StatCard } from "@/components/ui/StatCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { unwrap } from "@/lib/api/client";
import { getShippingStats } from "@/lib/api/shipping";

const LINKS = [
  { href: "/shipping/verification", label: "Verification queue", icon: PackageCheck }, { href: "/shipping/active", label: "Active shipments", icon: Truck },
  { href: "/shipping/ndr", label: "NDR queue", icon: AlertTriangle }, { href: "/shipping/rto", label: "RTO queue", icon: RotateCcw },
  { href: "/shipping/unconfirmed", label: "Unconfirmed COD", icon: Phone }, { href: "/shipping/packaging", label: "Packaging", icon: Boxes },
  { href: "/shipping/zones", label: "Delivery zones", icon: PackageX }, { href: "/shipping/providers", label: "Providers", icon: Settings2 },
];

export function ShippingDashboard() {
  const { data, isLoading, error } = useSWR("shipping-stats", () => unwrap(getShippingStats()), { refreshInterval: 30_000 });
  return (
    <div className="space-y-6">
      <PageHeader title="Shipping" subtitle="Automated pipeline: packaging → courier → label → staff verification → tracking" />
      {error && <p role="alert" className="rounded-lg bg-error/10 p-3 text-sm text-error">{(error as Error).message}</p>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard icon={PackageCheck} label="Pending Verification" value={data?.pendingVerification ?? 0} loading={isLoading} />
        <StatCard icon={Truck} label="In Transit" value={data?.inTransit ?? 0} loading={isLoading} />
        <StatCard icon={CheckCircle2} label="Delivered Today" value={data?.deliveredToday ?? 0} loading={isLoading} />
        <StatCard icon={AlertTriangle} label="NDR Open" value={data?.ndrOpen ?? 0} loading={isLoading} />
        <StatCard icon={RotateCcw} label="RTO This Week" value={data?.rtoThisWeek ?? 0} loading={isLoading} />
      </div>
      {(data?.unconfirmedCod ?? 0) > 0 && <p className="rounded-lg bg-warning/15 p-3 text-sm text-amber-800"><b>{data!.unconfirmedCod}</b> COD order(s) are waiting for staff in <Link className="underline" href="/shipping/unconfirmed">Unconfirmed COD</Link>.</p>}
      {(data?.lowStockPackaging ?? 0) > 0 && <p className="rounded-lg bg-warning/15 p-3 text-sm text-amber-800"><b>{data!.lowStockPackaging}</b> packaging item(s) are at or below their reorder level — <Link className="underline" href="/shipping/packaging">restock</Link>.</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {LINKS.map((l) => <Link key={l.href} href={l.href} className="card flex items-center gap-3 p-4 text-sm font-semibold text-secondary transition hover:border-primary"><l.icon className="h-5 w-5 text-primary" aria-hidden />{l.label}</Link>)}
      </div>
    </div>
  );
}
