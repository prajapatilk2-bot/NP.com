"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import useSWR from "swr";
import { Input, Select } from "@/components/ui/FormField";
import { unwrap } from "@/lib/api/client";
import { listSegments } from "@/lib/api/segments";
import { MediaField } from "@/components/media/MediaField";
import { LinkPicker } from "@/components/cms/LinkPicker";
import { type LinkTarget } from "@nutropact/blocks";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { usePaged } from "@/hooks/usePaged";
import { createBanner, deleteBanner, listBanners, updateBanner } from "@/lib/api/cms";
import { formatDate, fromLocalInput, toLocalInput } from "@/lib/format";
import type { Banner } from "@/types/api";

const url = (req: boolean) => z.string().trim().refine((v) => (v === "" ? !req : /^https?:\/\//.test(v)), req ? "A valid http(s) URL is required" : "Must start with http(s)://");
const schema = z.object({
  name: z.string().trim().min(1, "Name is required"), imageUrl: url(true), mobileImageUrl: url(false), tabletImageUrl: url(false),
  imageMediaId: z.string().optional(), mobileImageMediaId: z.string().optional(), tabletImageMediaId: z.string().optional(),
  linkUrl: z.string().trim().refine((v) => v === "" || /^(\/|https?:\/\/)/.test(v), "Use a /relative path or http(s) URL"),
  altText: z.string(), isActive: z.boolean(), sortOrder: z.string().refine((v) => v === "" || (Number.isInteger(Number(v)) && Number(v) >= 0), "Whole number ≥ 0"),
  startsAt: z.string(), endsAt: z.string(), targetSegmentId: z.string(),
}).refine((v) => !v.startsAt || !v.endsAt || new Date(v.endsAt) > new Date(v.startsAt), { path: ["endsAt"], message: "Must be after the start" });
type Values = z.infer<typeof schema>;

function BannerModal({ banner, onClose, onSaved }: { banner: Banner | null; onClose: () => void; onSaved: () => void }) {
  const { addToast } = useToast();
  const { register, control, handleSubmit, setValue, watch, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: banner?.name ?? "", imageUrl: banner?.imageUrl ?? "", mobileImageUrl: banner?.mobileImageUrl ?? "", tabletImageUrl: banner?.tabletImageUrl ?? "", tabletImageMediaId: banner?.tabletImageMediaId ?? undefined, imageMediaId: banner?.imageMediaId ?? undefined, mobileImageMediaId: banner?.mobileImageMediaId ?? undefined, linkUrl: banner?.linkUrl ?? "", altText: banner?.altText ?? "", isActive: banner?.isActive ?? true, sortOrder: String(banner?.sortOrder ?? 0), startsAt: toLocalInput(banner?.startsAt), endsAt: toLocalInput(banner?.endsAt), targetSegmentId: banner?.targetSegmentId ?? "" },
  });
  const segments = useSWR("segments-all", () => unwrap(listSegments()), { revalidateOnFocus: false });
  const onSubmit = async (v: Values) => {
    const body = { name: v.name, imageUrl: v.imageUrl, mobileImageUrl: v.mobileImageUrl || undefined, tabletImageUrl: v.tabletImageUrl || undefined, tabletImageMediaId: v.tabletImageMediaId || null, imageMediaId: v.imageMediaId || null, mobileImageMediaId: v.mobileImageMediaId || null, linkUrl: v.linkUrl || undefined, altText: v.altText || undefined, isActive: v.isActive, sortOrder: v.sortOrder === "" ? undefined : Number(v.sortOrder), startsAt: fromLocalInput(v.startsAt), endsAt: fromLocalInput(v.endsAt), targetSegmentId: v.targetSegmentId || null };
    const r = banner ? await updateBanner(banner.id, body) : await createBanner(body);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast("Banner saved", "success");
    onSaved();
  };
  return (
    <Modal open onOpenChange={(o) => !o && !isSubmitting && onClose()} title={banner ? "Edit banner" : "Add banner"} className="max-w-xl">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
        <Input label="Name" error={errors.name?.message} {...register("name")} />
        <Controller control={control} name="imageUrl" render={({ field }) => <MediaField kind="any" label="Desktop image or video (≥1024px)" hint="JPG/PNG/WebP up to 10 MB, or MP4/WebM up to 100 MB" value={{ mediaId: watch("imageMediaId"), externalUrl: field.value || undefined }} onChange={(v) => { field.onChange(v.media?.url ?? v.externalUrl ?? ""); setValue("imageMediaId", v.mediaId); }} error={errors.imageUrl?.message} />} />
        <Controller control={control} name="tabletImageUrl" render={({ field }) => <MediaField kind="any" label="Tablet image or video (768–1023px, optional)" hint="Falls back to the desktop image when empty" value={{ mediaId: watch("tabletImageMediaId"), externalUrl: field.value || undefined }} onChange={(v) => { field.onChange(v.media?.url ?? v.externalUrl ?? ""); setValue("tabletImageMediaId", v.mediaId); }} error={errors.tabletImageUrl?.message} />} />
        <Controller control={control} name="mobileImageUrl" render={({ field }) => <MediaField kind="any" label="Mobile image or video (<768px, optional)" hint="Falls back to the tablet image, then the desktop image" value={{ mediaId: watch("mobileImageMediaId"), externalUrl: field.value || undefined }} onChange={(v) => { field.onChange(v.media?.url ?? v.externalUrl ?? ""); setValue("mobileImageMediaId", v.mediaId); }} error={errors.mobileImageUrl?.message} />} />
        <Controller control={control} name="linkUrl" render={({ field }) => (
          <LinkPicker value={typeof field.value === "string" ? { type: "url", url: field.value, newTab: false } : (field.value as LinkTarget | null)} onChange={(v) => field.onChange((v as { url: string }).url || "")} />
        )} />
        <Input label="Alt text" {...register("altText")} />
        <div className="grid grid-cols-2 gap-3"><Input label="Sort order" inputMode="numeric" error={errors.sortOrder?.message} {...register("sortOrder")} /><div className="flex items-end pb-2"><Controller control={control} name="isActive" render={({ field }) => <Switch label="Active" checked={field.value} onCheckedChange={field.onChange} />} /></div></div>
        <div className="grid grid-cols-2 gap-3"><Input label="Starts at" type="datetime-local" {...register("startsAt")} /><Input label="Ends at" type="datetime-local" error={errors.endsAt?.message} {...register("endsAt")} /></div>
        <Select label="Target segment" hint="Signed-in customers in this segment see this banner first. Everyone else won’t see it." {...register("targetSegmentId")}>
          <option value="">(All visitors)</option>{(segments.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}{s.isAutoManaged ? " · Auto-managed" : ""}</option>)}
        </Select>
        <div className="flex justify-end gap-3 pt-2"><Button variant="outline" onClick={onClose} disabled={isSubmitting}>Cancel</Button><Button type="submit" loading={isSubmitting}>Save banner</Button></div>
      </form>
    </Modal>
  );
}

export function BannersView() {
  const { addToast } = useToast();
  const [editing, setEditing] = useState<Banner | "new" | null>(null);
  const [toDelete, setToDelete] = useState<Banner | null>(null);
  const t = usePaged<Banner, Record<string, never>>("cms-banners", (q) => listBanners({ page: q.page, limit: q.limit }), {});
  const segs = useSWR("segments-all", () => unwrap(listSegments()), { revalidateOnFocus: false });
  const segName = (id: string) => segs.data?.find((s) => s.id === id)?.name ?? "Segment";
  const schedule = (b: Banner) => (b.startsAt || b.endsAt ? `${b.startsAt ? formatDate(b.startsAt) : "…"} → ${b.endsAt ? formatDate(b.endsAt) : "…"}` : "Always");
  const columns: ColumnDef<Banner>[] = [
    { header: "Name", accessorKey: "name", cell: ({ row }) => <span className="font-semibold text-secondary">{row.original.name}</span> },
    { header: "Image", id: "img", enableSorting: false, cell: ({ row }) => row.original.imageMedia?.kind === "VIDEO"
        ? (row.original.imageMedia.posterUrl /* eslint-disable-next-line @next/next/no-img-element */ ? <img src={row.original.imageMedia.posterUrl} alt="" className="h-10 w-16 rounded object-cover" /> : <span className="flex h-10 w-16 items-center justify-center rounded bg-zinc-100 text-xs text-zinc-500">Video</span>)
        : /* eslint-disable-next-line @next/next/no-img-element */ <img src={row.original.imageUrl} alt="" className="h-10 w-16 rounded object-cover" /> },
    { header: "Active", id: "active", cell: ({ row }) => <StatusBadge status={row.original.isActive ? "ACTIVE" : "INACTIVE"} /> },
    { header: "Audience", id: "audience", enableSorting: false, cell: ({ row }) => (row.original.targetSegmentId ? <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-700">{segName(row.original.targetSegmentId)}</span> : <span className="text-zinc-500">All visitors</span>) },
    { header: "Order", accessorKey: "sortOrder" },
    { header: "Schedule", id: "schedule", enableSorting: false, cell: ({ row }) => schedule(row.original) },
    { header: "", id: "actions", enableSorting: false, cell: ({ row }) => <RequireRole role={WRITE_ROLES}><div className="flex justify-end gap-1"><Button variant="ghost" size="icon" aria-label={`Edit ${row.original.name}`} onClick={() => setEditing(row.original)}><Pencil className="h-4 w-4" /></Button><Button variant="ghost" size="icon" aria-label={`Delete ${row.original.name}`} onClick={() => setToDelete(row.original)}><Trash2 className="h-4 w-4 text-error" /></Button></div></RequireRole> },
  ];
  return (
    <>
      <PageHeader title="Banners" actions={<RequireRole role={WRITE_ROLES}><Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add Banner</Button></RequireRole>} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(b) => b.id} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} emptyTitle="No banners yet" />
      {editing && <BannerModal banner={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void t.mutate(); }} />}
      <ConfirmDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)} destructive title="Delete banner?" confirmLabel="Delete" description={<>“{toDelete?.name}” will be removed from the storefront.</>}
        onConfirm={async () => { const r = await deleteBanner(toDelete!.id); if (r.error) addToast(r.error.message, "error"); else { addToast("Banner deleted", "success"); await t.mutate(); } }} />
    </>
  );
}
