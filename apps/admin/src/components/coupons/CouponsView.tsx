"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { ExportButton } from "@/components/ui/ExportButton";
import { Input, Select } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { createCoupon, deleteCoupon, listCoupons, updateCoupon } from "@/lib/api/coupons";
import { formatDate, formatINR, fromLocalInput, toLocalInput, toNumber } from "@/lib/format";
import type { Coupon } from "@/types/api";

const opt = (label: string, int = false) => z.string().refine((v) => v === "" || (Number.isFinite(Number(v)) && Number(v) >= 0 && (!int || Number.isInteger(Number(v)))), `${label}: enter a valid number`);
const schema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/, "3–32 chars: A–Z, 0–9, _ or -"),
  name: z.string().trim().min(1, "Name is required"),
  type: z.enum(["PERCENTAGE", "FIXED_AMOUNT", "FREE_SHIPPING"]),
  value: z.string(),
  minimumOrderAmount: opt("Minimum order"), maximumDiscountAmount: opt("Max discount"), usageLimit: opt("Usage limit", true), perCustomerLimit: opt("Per-customer limit", true),
  startsAt: z.string(), endsAt: z.string(), isActive: z.boolean(),
}).refine((v) => v.type === "FREE_SHIPPING" || (v.value !== "" && Number(v.value) > 0), { path: ["value"], message: "Enter a value above 0" })
  .refine((v) => v.type !== "PERCENTAGE" || Number(v.value) <= 100, { path: ["value"], message: "Percentage can't exceed 100" })
  .refine((v) => !v.startsAt || !v.endsAt || new Date(v.endsAt) > new Date(v.startsAt), { path: ["endsAt"], message: "Must be after the start" });
type Values = z.infer<typeof schema>;
const n = (s: string) => (s === "" ? undefined : Number(s));

function CouponModal({ coupon, onClose, onSaved }: { coupon: Coupon | null; onClose: () => void; onSaved: () => void }) {
  const { addToast } = useToast();
  const { register, control, watch, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { code: coupon?.code ?? "", name: coupon?.name ?? "", type: coupon?.type ?? "PERCENTAGE", value: coupon ? String(toNumber(coupon.value)) : "", minimumOrderAmount: coupon?.minimumOrderAmount ? String(toNumber(coupon.minimumOrderAmount)) : "", maximumDiscountAmount: coupon?.maximumDiscountAmount ? String(toNumber(coupon.maximumDiscountAmount)) : "", usageLimit: coupon?.usageLimit?.toString() ?? "", perCustomerLimit: coupon?.perCustomerLimit?.toString() ?? "", startsAt: toLocalInput(coupon?.startsAt), endsAt: toLocalInput(coupon?.endsAt), isActive: coupon?.isActive ?? true },
  });
  const type = watch("type");
  const onSubmit = async (v: Values) => {
    const body = { name: v.name, type: v.type, value: v.type === "FREE_SHIPPING" ? undefined : Number(v.value), minimumOrderAmount: n(v.minimumOrderAmount), maximumDiscountAmount: n(v.maximumDiscountAmount), usageLimit: n(v.usageLimit), perCustomerLimit: n(v.perCustomerLimit), startsAt: fromLocalInput(v.startsAt), endsAt: fromLocalInput(v.endsAt), isActive: v.isActive };
    const r = coupon ? await updateCoupon(coupon.id, body) : await createCoupon({ ...body, value: body.value ?? 0, code: v.code });
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast("Coupon saved", "success");
    onSaved();
  };
  return (
    <Modal open onOpenChange={(o) => !o && !isSubmitting && onClose()} title={coupon ? "Edit coupon" : "Add coupon"} className="max-w-xl">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-3 sm:grid-cols-2">
        <Input label="Code" disabled={!!coupon} hint={coupon ? "Codes can't be changed" : undefined} error={errors.code?.message} style={{ textTransform: "uppercase" }} {...register("code")} />
        <Input label="Name" error={errors.name?.message} {...register("name")} />
        <Select label="Type" {...register("type")}><option value="PERCENTAGE">Percentage</option><option value="FIXED_AMOUNT">Fixed amount</option><option value="FREE_SHIPPING">Free shipping</option></Select>
        <Input label={type === "PERCENTAGE" ? "Value (%)" : "Value (₹)"} inputMode="decimal" error={errors.value?.message} {...register("value")} />
        <Input label="Minimum order (₹)" inputMode="decimal" error={errors.minimumOrderAmount?.message} {...register("minimumOrderAmount")} />
        <Input label="Max discount (₹)" inputMode="decimal" error={errors.maximumDiscountAmount?.message} {...register("maximumDiscountAmount")} />
        <Input label="Usage limit" inputMode="numeric" error={errors.usageLimit?.message} {...register("usageLimit")} />
        <Input label="Per-customer limit" inputMode="numeric" error={errors.perCustomerLimit?.message} {...register("perCustomerLimit")} />
        <Input label="Starts at" type="datetime-local" error={errors.startsAt?.message} {...register("startsAt")} />
        <Input label="Ends at" type="datetime-local" error={errors.endsAt?.message} {...register("endsAt")} />
        <div className="sm:col-span-2"><Controller control={control} name="isActive" render={({ field }) => <Switch label="Active" checked={field.value} onCheckedChange={field.onChange} />} /></div>
        <div className="flex justify-end gap-3 pt-2 sm:col-span-2"><Button variant="outline" onClick={onClose} disabled={isSubmitting}>Cancel</Button><Button type="submit" loading={isSubmitting}>Save coupon</Button></div>
      </form>
    </Modal>
  );
}

export function CouponsView() {
  const { addToast } = useToast();
  const [editing, setEditing] = useState<Coupon | "new" | null>(null);
  const [toDelete, setToDelete] = useState<Coupon | null>(null);
  const t = usePaged<Coupon, Record<string, never>>("coupons", (q) => listCoupons({ page: q.page, limit: q.limit, search: q.search }), {});
  const value = (c: Coupon) => (c.type === "PERCENTAGE" ? `${toNumber(c.value)}%` : c.type === "FREE_SHIPPING" ? "Free shipping" : formatINR(c.value));
  const columns: ColumnDef<Coupon>[] = [
    { header: "Code", accessorKey: "code", cell: ({ row }) => <span className="font-mono font-semibold text-secondary">{row.original.code}</span> },
    { header: "Name", accessorKey: "name" },
    { header: "Type", accessorKey: "type", cell: ({ row }) => row.original.type.replace("_", " ").toLowerCase() },
    { header: "Value", id: "value", accessorFn: (c) => toNumber(c.value), cell: ({ row }) => value(row.original) },
    { header: "Used / limit", id: "used", accessorFn: (c) => c.usedCount, cell: ({ row }) => `${row.original.usedCount} / ${row.original.usageLimit ?? "∞"}` },
    { header: "Status", id: "active", cell: ({ row }) => <StatusBadge status={row.original.isActive ? "ACTIVE" : "INACTIVE"} /> },
    { header: "Expires", id: "expires", accessorFn: (c) => c.endsAt ?? "", cell: ({ row }) => (row.original.endsAt ? formatDate(row.original.endsAt) : "Never") },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => (
      <div className="flex items-center justify-end gap-1">
        <Link href={`/promotions/coupons/${row.original.id}/usage`} className="mr-2 text-sm font-semibold text-primary hover:underline">View Usage</Link>
        <RequireRole role={WRITE_ROLES}>
          <Button variant="ghost" size="icon" aria-label={`Edit ${row.original.code}`} onClick={() => setEditing(row.original)}><Pencil className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" aria-label={`Delete ${row.original.code}`} onClick={() => setToDelete(row.original)}><Trash2 className="h-4 w-4 text-error" /></Button>
        </RequireRole>
      </div>) },
  ];
  return (
    <>
      <PageHeader title="Coupons" actions={<><ExportButton rows={t.rows} filename="coupons" columns={[{ header: "Code", value: (c) => c.code }, { header: "Name", value: (c) => c.name }, { header: "Type", value: (c) => c.type }, { header: "Value", value: (c) => c.value }, { header: "Used", value: (c) => c.usedCount }, { header: "Limit", value: (c) => c.usageLimit }, { header: "Active", value: (c) => (c.isActive ? "yes" : "no") }]} /><RequireRole role={WRITE_ROLES}><Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add Coupon</Button></RequireRole></>} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(c) => c.id} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} search={{ value: t.search, onChange: t.setSearch, placeholder: "Search code or name…" }} emptyTitle="No coupons yet" />
      {editing && <CouponModal coupon={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void t.mutate(); }} />}
      <ConfirmDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)} destructive title="Deactivate coupon?" confirmLabel="Delete" description={<>Coupon <b>{toDelete?.code}</b> is soft-deleted: it stops working immediately but its usage history is kept.</>}
        onConfirm={async () => { const r = await deleteCoupon(toDelete!.id); if (r.error) addToast(r.error.message, "error"); else { addToast("Coupon deleted", "success"); await t.mutate(); } }} />
    </>
  );
}
