"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { usePaged } from "@/hooks/usePaged";
import { getCouponUsage } from "@/lib/api/coupons";
import { formatDateTime, formatINR, fullName } from "@/lib/format";
import type { CouponUsage } from "@/types/api";

const columns: ColumnDef<CouponUsage>[] = [
  { header: "Order", id: "order", accessorFn: (u) => u.order.orderNumber, cell: ({ row }) => <Link href={`/orders/${row.original.order.id}`} className="font-semibold text-primary hover:underline">{row.original.order.orderNumber}</Link> },
  { header: "Customer", id: "customer", accessorFn: (u) => u.customer?.email ?? "Guest", cell: ({ row }) => (row.original.customer ? <Link href={`/customers/${row.original.customer.id}`} className="hover:underline">{fullName(row.original.customer) || row.original.customer.email}</Link> : "Guest") },
  { header: "Order total", id: "total", cell: ({ row }) => formatINR(row.original.order.totalAmount) },
  { header: "Used at", accessorKey: "usedAt", cell: ({ row }) => formatDateTime(row.original.usedAt) },
];

export function CouponUsageView({ id }: { id: string }) {
  const t = usePaged<CouponUsage, Record<string, never>>(`coupon-usage-${id}`, (q) => getCouponUsage(id, { page: q.page, limit: q.limit }), {});
  return (
    <>
      <PageHeader title="Coupon usage" actions={<Button asChild variant="outline"><Link href="/promotions/coupons">← Coupons</Link></Button>} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(u) => u.id} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} emptyTitle="This coupon hasn't been used yet" />
    </>
  );
}
