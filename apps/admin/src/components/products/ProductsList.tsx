"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus, Power, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { ExportButton } from "@/components/ui/ExportButton";
import { Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { unwrap } from "@/lib/api/client";
import { listCategories } from "@/lib/api/categories";
import { deleteProduct, listProducts, updateProduct } from "@/lib/api/products";
import { formatINR } from "@/lib/format";
import type { Category, Product } from "@/types/api";

export const flattenCategories = (tree: Category[], depth = 0): { id: string; name: string; depth: number }[] =>
  tree.flatMap((c) => [{ id: c.id, name: c.name, depth }, ...flattenCategories(c.children ?? [], depth + 1)]);

export function ProductsList() {
  const { addToast } = useToast();
  const [toDelete, setToDelete] = useState<Product | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const cats = useSWR("categories-tree", () => unwrap(listCategories()), { revalidateOnFocus: false });
  const t = usePaged<Product, { categoryId: string; status: string }>("products", (q) => listProducts({ page: q.page, limit: q.limit, search: q.search, categoryId: q.categoryId || undefined, isActive: q.status === "" ? undefined : q.status === "active" }), { categoryId: "", status: "" });

  const patch = async (p: Product, body: { isActive?: boolean; isFeatured?: boolean }) => {
    setBusyId(p.id);
    const r = await updateProduct(p.id, body);
    setBusyId(null);
    if (r.error) addToast(r.error.message, "error"); else { addToast("Product updated", "success"); await t.mutate(); }
  };

  const columns: ColumnDef<Product>[] = [
    { header: "", id: "image", enableSorting: false, cell: ({ row }) => row.original.images[0] ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={row.original.images[0].url} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <div className="h-10 w-10 rounded-lg bg-zinc-100" /> },
    { header: "Name", accessorKey: "name", cell: ({ row }) => <Link href={`/products/${row.original.id}/edit`} className="font-semibold text-secondary hover:text-primary">{row.original.name}</Link> },
    { header: "SKU", id: "sku", accessorFn: (p) => p.variants[0]?.sku ?? "", cell: ({ row }) => <span className="font-mono text-xs">{row.original.variants[0]?.sku ?? "—"}</span> },
    { header: "Price", id: "price", accessorFn: (p) => Number(p.variants[0]?.price ?? 0), cell: ({ row }) => (row.original.variants[0] ? formatINR(row.original.variants[0].price) : "—") },
    { header: "Stock", id: "stock", accessorFn: (p) => p.variants.reduce((s, v) => s + v.availableQuantity, 0) },
    { header: "Status", id: "status", cell: ({ row }) => <StatusBadge status={row.original.isActive ? "ACTIVE" : "INACTIVE"} /> },
    { header: "Featured", id: "featured", enableSorting: false, cell: ({ row }) => <RequireRole role={WRITE_ROLES} fallback={row.original.isFeatured ? "Yes" : "No"}><Switch checked={row.original.isFeatured} disabled={busyId === row.original.id} onCheckedChange={(v) => void patch(row.original, { isFeatured: v })} /></RequireRole> },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => (
      <div className="flex justify-end gap-1">
        <RequireRole role={WRITE_ROLES}>
          <Button asChild variant="ghost" size="icon"><Link href={`/products/${row.original.id}/edit`} aria-label={`Edit ${row.original.name}`}><Pencil className="h-4 w-4" /></Link></Button>
          <Button variant="ghost" size="icon" aria-label={row.original.isActive ? "Deactivate" : "Activate"} title={row.original.isActive ? "Deactivate" : "Activate"} loading={busyId === row.original.id} onClick={() => void patch(row.original, { isActive: !row.original.isActive })}><Power className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" aria-label={`Delete ${row.original.name}`} onClick={() => setToDelete(row.original)}><Trash2 className="h-4 w-4 text-error" /></Button>
        </RequireRole>
      </div>
    ) },
  ];

  return (
    <>
      <PageHeader title="Products" subtitle="Manage your catalogue" actions={<>
        <ExportButton rows={t.rows} filename="products" columns={[{ header: "Name", value: (p) => p.name }, { header: "SKU", value: (p) => p.variants[0]?.sku }, { header: "Price", value: (p) => p.variants[0]?.price }, { header: "Stock", value: (p) => p.variants.reduce((s, v) => s + v.availableQuantity, 0) }, { header: "Active", value: (p) => (p.isActive ? "yes" : "no") }, { header: "Featured", value: (p) => (p.isFeatured ? "yes" : "no") }]} />
        <RequireRole role={WRITE_ROLES}><Button asChild><Link href="/products/new"><Plus className="h-4 w-4" /> Add Product</Link></Button></RequireRole>
      </>} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(p) => p.id}
        pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }}
        search={{ value: t.search, onChange: t.setSearch, placeholder: "Search name or SKU…" }}
        emptyTitle="No products found" emptyText="Try a different search or add your first product."
        toolbar={<>
          <Select aria-label="Category" value={t.filters.categoryId} onChange={(e) => t.setFilter("categoryId", e.target.value)} className="w-48"><option value="">All categories</option>{flattenCategories(cats.data ?? []).map((c) => <option key={c.id} value={c.id}>{`${"— ".repeat(c.depth)}${c.name}`}</option>)}</Select>
          <Select aria-label="Status" value={t.filters.status} onChange={(e) => t.setFilter("status", e.target.value)} className="w-36"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></Select>
        </>} />
      <ConfirmDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)} destructive title="Delete product?" confirmLabel="Delete" description={<>“{toDelete?.name}” will be deactivated and hidden from the storefront. Existing orders keep their history.</>}
        onConfirm={async () => { const r = await deleteProduct(toDelete!.id); if (r.error) addToast(r.error.message, "error"); else { addToast("Product deleted", "success"); await t.mutate(); } }} />
    </>
  );
}
