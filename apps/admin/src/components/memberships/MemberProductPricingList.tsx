"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/context/ToastContext";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { Input } from "@/components/ui/FormField";
import { Switch } from "@/components/ui/Switch";
import { Plus } from "lucide-react";
import { listMemberProductPrices, setMemberProductPrice, deleteMemberProductPrice } from "@/lib/api/memberships";
import { unwrap } from "@/lib/api/client";
import type { MemberProductPrice } from "@/types/api";

export function MemberProductPricingList() {
  const { addToast } = useToast();
  const [prices, setPrices] = useState<MemberProductPrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<MemberProductPrice | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    try {
      setLoading(true);
      const data = await unwrap(listMemberProductPrices({ page: 1, limit: 100, isFreeForMembers: undefined }));
      setPrices(data.data);
    } catch (e: any) {
      setError(e.message);
      addToast(e.message || "Failed to load pricing", "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleMemberPriceChange(p: MemberProductPrice, field: "memberPrice" | "isFreeForMembers", value: string | boolean) {
    setSavingId(p.productId);
    try {
      const dto: any = { productId: p.productId };
      if (field === "memberPrice") dto.memberPrice = value === "" ? null : value;
      else dto.isFreeForMembers = value;
      await unwrap(setMemberProductPrice(dto));
      addToast("Product pricing updated", "success");
      await load();
    } catch (e: any) {
      addToast(e.message || "Failed to update pricing", "error");
    } finally {
      setSavingId(null);
    }
  }

  async function handleDelete() {
    if (!toDelete) return;
    try {
      await unwrap(deleteMemberProductPrice(toDelete.productId));
      addToast("Member pricing removed", "success");
      await load();
    } catch (e: any) {
      addToast(e.message || "Failed to remove pricing", "error");
    } finally {
      setToDelete(null);
    }
  }

  const columns = [
    { header: "Product", accessorKey: "productName", cell: ({ row }: any) => <div className="flex items-center gap-2"><span className="font-semibold text-secondary">{row.original.productName}</span><span className="text-xs font-mono text-zinc-400">/{row.original.productSlug}</span></div> },
    { header: "Member Price", accessorKey: "memberPrice", cell: ({ row }: any) => {
        const p = row.original;
        return (
          <Input
            value={p.memberPrice ?? ""}
            onChange={(e) => handleMemberPriceChange(p, "memberPrice", e.target.value)}
            type="number"
            step="0.01"
            min="0"
            className="w-24 text-sm"
            placeholder="–"
            disabled={savingId === p.productId}
          />
        );
      } },
    { header: "Free for Members", accessorKey: "isFreeForMembers", cell: ({ row }: any) => {
        const p = row.original;
        return (
          <Switch
            checked={p.isFreeForMembers}
            onCheckedChange={(v) => handleMemberPriceChange(p, "isFreeForMembers", v)}
            disabled={savingId === p.productId}
          />
        );
      } },
    { header: "Free From", accessorKey: "freeForMembersStartDate", cell: ({ row }: any) => row.original.freeForMembersStartDate ? <span className="text-xs text-zinc-500">{new Date(row.original.freeForMembersStartDate).toLocaleDateString()}</span> : <span className="text-xs text-zinc-400">–</span> },
    { header: "Free Until", accessorKey: "freeForMembersEndDate", cell: ({ row }: any) => row.original.freeForMembersEndDate ? <span className="text-xs text-zinc-500">{new Date(row.original.freeForMembersEndDate).toLocaleDateString()}</span> : <span className="text-xs text-zinc-500">Permanent</span> },
    { header: "", accessorKey: "actions", enableSorting: false, cell: ({ row }: any) => (
      <button type="button" className="text-sm text-error hover:underline" onClick={() => setToDelete(row.original)}>Remove</button>
    )},
  ];

  return (
    <>
      <PageHeader title="Member Product Pricing" subtitle="Set member-exclusive prices and free products" />
      <div className="mt-6 card overflow-hidden">
        {loading ? (
          <div className="p-6 text-center text-zinc-500">Loading pricing…</div>
        ) : error ? (
          <div className="p-6 text-center text-error">{error}</div>
        ) : prices.length === 0 ? (
          <div className="p-12 text-center"><p className="text-zinc-500">No products have member pricing yet. Add products from the catalog.</p></div>
        ) : (
          <DataTable
            columns={columns}
            data={prices}
            loading={false}
            getRowId={(p) => p.productId}
            emptyTitle="No member pricing"
            emptyText="Set member prices for products to get started."
          />
        )}
      </div>
      <button type="button" onClick={() => {
        // Navigate to products to add pricing - this is a placeholder action
        addToast("Go to Products to set member pricing per product", "info");
      }} className="mt-4 text-sm text-primary hover:underline">Manage Products</button>
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        destructive
        title="Remove member pricing?"
        confirmLabel="Remove"
        description={<>Remove member price and free-for-members flag for “{toDelete?.productName}”.</>}
        onConfirm={handleDelete}
      />
    </>
  );
}
