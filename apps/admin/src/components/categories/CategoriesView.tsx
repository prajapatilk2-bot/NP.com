"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import useSWR from "swr";
import { z } from "zod";
import { flattenCategories } from "@/components/products/ProductsList";
import { SeoPanel } from "@/components/seo/SeoPanel";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { MediaField } from "@/components/media/MediaField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { createCategory, deleteCategory, listCategories, reorderCategories, updateCategory } from "@/lib/api/categories";
import { unwrap } from "@/lib/api/client";
import { slugify } from "@/lib/format";
import type { Category } from "@/types/api";
import { FolderTree } from "lucide-react";
import { WhereUsedPanel } from "@/components/cms/WhereUsedPanel";

const schema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  slug: z.string().trim().refine((s) => s === "" || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s), "Lowercase letters, numbers and hyphens only"),
  description: z.string(), parentId: z.string(), imageUrl: z.string().trim().refine((s) => s === "" || /^https?:\/\//.test(s), "Must start with http(s)://"),
  imageMediaId: z.string().optional(),
  sortOrder: z.string().refine((s) => s === "" || (Number.isInteger(Number(s)) && Number(s) >= 0), "Whole number ≥ 0"),
  isActive: z.boolean(), metaTitle: z.string(), metaDescription: z.string(),
});
type Values = z.infer<typeof schema>;

function CategoryModal({ editing, all, onClose, onSaved }: { editing: Category | "new"; all: Category[]; onClose: () => void; onSaved: () => void }) {
  const { addToast } = useToast();
  const cat = editing === "new" ? null : editing;
  const { register, control, handleSubmit, setValue, watch, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: cat?.name ?? "", slug: cat?.slug ?? "", description: cat?.description ?? "", parentId: cat?.parentId ?? "", imageUrl: cat?.imageUrl ?? "", imageMediaId: cat?.imageMediaId ?? undefined, sortOrder: String(cat?.sortOrder ?? 0), isActive: cat?.isActive ?? true, metaTitle: cat?.metaTitle ?? "", metaDescription: cat?.metaDescription ?? "" },
  });
  // A category can't be its own parent (the API also guards cycles).
  const parents = flattenCategories(all).filter((c) => c.id !== cat?.id);
  const onSubmit = async (v: Values) => {
    const body = { name: v.name, slug: v.slug || undefined, description: v.description || undefined, imageUrl: v.imageUrl || undefined, imageMediaId: v.imageMediaId || null, sortOrder: v.sortOrder === "" ? undefined : Number(v.sortOrder), isActive: v.isActive, ...(cat ? {} : { metaTitle: v.metaTitle || undefined, metaDescription: v.metaDescription || undefined }) };
    const r = cat ? await updateCategory(cat.id, { ...body, parentId: v.parentId || null }) : await createCategory({ ...body, parentId: v.parentId || undefined });
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast("Category saved", "success");
    onSaved();
  };
  return (
    <Modal open onOpenChange={(o) => !o && !isSubmitting && onClose()} title={cat ? "Edit category" : "Add category"} className="max-w-xl">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
        <Input label="Name" error={errors.name?.message} {...register("name", { onChange: (e) => { if (!cat) setValue("slug", slugify(e.target.value)); } })} />
        <Input label="Slug" error={errors.slug?.message} {...register("slug")} />
        <Textarea label="Description" rows={2} {...register("description")} />
        <Select label="Parent category" {...register("parentId")}><option value="">None (top level)</option>{parents.map((c) => <option key={c.id} value={c.id}>{`${"— ".repeat(c.depth)}${c.name}`}</option>)}</Select>
        <Controller control={control} name="imageUrl" render={({ field }) => <MediaField kind="any" label="Category image or video" hint="Shown on the homepage category tiles" value={{ mediaId: watch("imageMediaId"), externalUrl: field.value || undefined }} onChange={(v) => { field.onChange(v.media?.url ?? v.externalUrl ?? ""); setValue("imageMediaId", v.mediaId); }} error={errors.imageUrl?.message} />} />
        <Input label="Sort order" inputMode="numeric" error={errors.sortOrder?.message} {...register("sortOrder")} />
        {!cat && <><Input label="Meta title" {...register("metaTitle")} /><Textarea label="Meta description" rows={2} {...register("metaDescription")} /></>}
        <Controller control={control} name="isActive" render={({ field }) => <Switch label="Active" checked={field.value} onCheckedChange={field.onChange} />} />
        <div className="flex justify-end gap-3 pt-2"><Button variant="outline" onClick={onClose} disabled={isSubmitting}>Cancel</Button><Button type="submit" loading={isSubmitting}>Save</Button></div>
      </form>
      {cat && (
        <>
          <WhereUsedPanel targetType="category" targetId={cat.id} label="category" />
          <div className="mt-5 border-t border-zinc-200 pt-4">
          <h3 className="mb-3 text-sm font-bold text-secondary">SEO</h3>
          <SeoPanel kind="category" id={cat.id} name={cat.name} descriptionSource={cat.description ?? ""}
            initial={{ metaTitle: cat.metaTitle ?? "", metaDescription: cat.metaDescription ?? "", ogImage: cat.ogImage ?? "", faqItems: cat.faqItems }} onSaved={onSaved} />
        </div>
        </>
      )}
    </Modal>
  );
}

export function CategoriesView() {
  const { addToast } = useToast();
  const { data, error, isLoading, mutate } = useSWR("categories-tree", () => unwrap(listCategories()), { revalidateOnFocus: false });
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [toDelete, setToDelete] = useState<Category | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  const move = async (siblings: Category[], index: number, dir: -1 | 1) => {
    const other = siblings[index + dir];
    const me = siblings[index];
    if (!other || !me) return;
    setMoving(me.id);
    // Re-number the whole sibling list so equal sortOrders can never leave the swap a no-op.
    const order = siblings.map((c) => c.id);
    [order[index], order[index + dir]] = [order[index + dir] as string, order[index] as string];
    const r = await reorderCategories(order.map((id, i) => ({ id, sortOrder: i })));
    setMoving(null);
    if (r.error) addToast(r.error.message, "error"); else await mutate();
  };

  const Row = ({ c, siblings, i, depth }: { c: Category; siblings: Category[]; i: number; depth: number }) => (
    <>
      <div className={depth === 0 ? "card flex flex-wrap items-center gap-3 p-4" : "flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 bg-white p-3"} style={{ marginLeft: depth * 24 }}>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-secondary">{c.name} <span className="ml-1 font-mono text-xs font-normal text-zinc-400">/{c.slug}</span></p>
          <p className="text-xs text-zinc-500">{c._count?.productMaps ?? 0} products · sort {c.sortOrder}</p>
        </div>
        <StatusBadge status={c.isActive ? "ACTIVE" : "INACTIVE"} />
        <RequireRole role={WRITE_ROLES}>
          <div className="flex gap-1">
            <Button variant="ghost" size="icon" aria-label="Move up" disabled={i === 0 || moving !== null} onClick={() => void move(siblings, i, -1)}><ArrowUp className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" aria-label="Move down" disabled={i === siblings.length - 1 || moving !== null} onClick={() => void move(siblings, i, 1)}><ArrowDown className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}><Pencil className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" aria-label={`Delete ${c.name}`} onClick={() => setToDelete(c)}><Trash2 className="h-4 w-4 text-error" /></Button>
          </div>
        </RequireRole>
      </div>
      {(c.children ?? []).map((ch, j) => <Row key={ch.id} c={ch} siblings={c.children} i={j} depth={depth + 1} />)}
    </>
  );

  return (
    <>
      <PageHeader title="Categories" subtitle="Organise the catalogue into a tree" actions={<RequireRole role={WRITE_ROLES}><Button onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add Category</Button></RequireRole>} />
      {isLoading ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>
        : error ? <p role="alert" className="text-error">{(error as Error).message}</p>
        : !data || data.length === 0 ? <div className="card"><EmptyState icon={FolderTree} heading="No categories yet" subtext="Create your first category to organise products." /></div>
        : <div className="space-y-2">{data.map((c, i) => <Row key={c.id} c={c} siblings={data} i={i} depth={0} />)}</div>}
      {editing && <CategoryModal editing={editing} all={data ?? []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void mutate(); }} />}
      <ConfirmDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)} destructive title="Delete category?" confirmLabel="Delete" description={<>“{toDelete?.name}” will be removed. This fails if products or sub-categories are still assigned to it.</>}
        onConfirm={async () => { const r = await deleteCategory(toDelete!.id); if (r.error) addToast(r.error.message, "error"); else { addToast("Category deleted", "success"); await mutate(); } }} />
    </>
  );
}
