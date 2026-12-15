"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import useSWR from "swr";
import { z } from "zod";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { FormField, Input, Textarea } from "@/components/ui/FormField";
import { MediaField } from "@/components/media/MediaField";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import { Switch } from "@/components/ui/Switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { listCategories } from "@/lib/api/categories";
import { unwrap } from "@/lib/api/client";
import { addImage, createProduct, createVariant, deleteImage, deleteVariant, reorderImages, updateProduct, updateVariant, type VariantInput } from "@/lib/api/products";
import { SeoPanel } from "@/components/seo/SeoPanel";
import { ProductDimensions } from "@/components/shipping/ProductDimensions";
import { ContentSectionsTab } from "@/components/product-sections/ContentSectionsTab";
import { PendingSectionsTab } from "@/components/product-sections/PendingSectionsTab";
import { clearPending, flushPending, loadPending, savePending, type PendingSection } from "@/lib/pending-sections";
import { slugify } from "@/lib/format";
import type { Product } from "@/types/api";

const MAX_PRODUCT_IMAGES = 5;
import { flattenCategories } from "./ProductsList";

const num = (label: string, required = false) => z.string().trim().refine((v) => (v === "" ? !required : Number.isFinite(Number(v)) && Number(v) >= 0), `${label}: enter a number ≥ 0`);
const schema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, numbers and hyphens only"),
  shortDescription: z.string().max(500),
  description: z.string(),
  categoryIds: z.array(z.string()),
  isFeatured: z.boolean(),
  isActive: z.boolean(),
  variants: z.array(z.object({ id: z.string().optional(), name: z.string().trim().min(1, "Name"), sku: z.string().trim().min(1, "SKU"), price: num("Price", true), comparePrice: num("Compare price"), costPrice: num("Cost price"), weight: num("Weight"), isActive: z.boolean() })).min(1, "Add at least one variant"),
  images: z.array(z.object({ id: z.string().optional(), url: z.string().trim().url("Enter a valid http(s) URL"), altText: z.string().max(200), mediaId: z.string().optional() })),
  metaTitle: z.string().max(200),
  metaDescription: z.string().max(400),
});
type Values = z.infer<typeof schema>;

const blankVariant = { name: "Default", sku: "", price: "", comparePrice: "", costPrice: "", weight: "", isActive: true };
const toNum = (s: string) => (s === "" ? undefined : Number(s));
const variantBody = (v: Values["variants"][number]): VariantInput => ({ name: v.name, sku: v.sku, price: Number(v.price), comparePrice: toNum(v.comparePrice), costPrice: toNum(v.costPrice), weight: toNum(v.weight), weightUnit: "G", isActive: v.isActive });

function defaults(p?: Product): Values {
  return {
    name: p?.name ?? "", slug: p?.slug ?? "", shortDescription: p?.shortDescription ?? "", description: p?.description ?? "",
    categoryIds: p?.categories.map((c) => c.id) ?? [], isFeatured: p?.isFeatured ?? false, isActive: p?.isActive ?? true,
    variants: p?.variants.length ? p.variants.map((v) => ({ id: v.id, name: v.name, sku: v.sku, price: String(v.price), comparePrice: v.comparePrice == null ? "" : String(v.comparePrice), costPrice: v.costPrice == null ? "" : String(v.costPrice), weight: v.weight == null ? "" : String(v.weight), isActive: v.isActive })) : [blankVariant],
    images: p?.images.map((i) => ({ id: i.id, url: i.url, altText: i.altText ?? "", mediaId: undefined })) ?? [],
    metaTitle: p?.metaTitle ?? "", metaDescription: p?.metaDescription ?? "",
  };
}

export function ProductForm({ product }: { product?: Product }) {
  const router = useRouter();
  const { addToast } = useToast();
  const cats = useSWR("categories-tree", () => unwrap(listCategories()), { revalidateOnFocus: false });
  const [slugTouched, setSlugTouched] = useState(!!product);
  const [saving, setSaving] = useState(false);
  // Sections for a product that doesn't exist yet. Mirrored to sessionStorage so a refresh or a failed save never loses them.
  const [pending, setPending] = useState<PendingSection[]>([]);
  const [pendingReady, setPendingReady] = useState(!!product);
  useEffect(() => { if (!product) { setPending(loadPending("new")); setPendingReady(true); } }, [product]);
  useEffect(() => { if (!product && pendingReady) savePending("new", pending); }, [product, pending, pendingReady]);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults(product) });
  const { register, control, handleSubmit, watch, setValue, formState: { errors } } = form;
  const variants = useFieldArray({ control, name: "variants" });
  const images = useFieldArray({ control, name: "images" });
  const original = product;

  const onSubmit = async (v: Values) => {
    setSaving(true);
    try {
      const base = { name: v.name, slug: v.slug, shortDescription: v.shortDescription || undefined, description: v.description || undefined, isActive: v.isActive, isFeatured: v.isFeatured, categoryIds: v.categoryIds };
      if (!original) {
        const r = await createProduct({ ...base, metaTitle: v.metaTitle || undefined, metaDescription: v.metaDescription || undefined, variants: v.variants.map(variantBody) });
        if (r.error) { addToast(r.error.message, "error"); return; }
        let failed = 0;
        for (const [i, img] of v.images.entries()) { const ir = await addImage(r.data.id, { url: img.url, altText: img.altText || undefined, sortOrder: i, mediaId: img.mediaId || null }); if (ir.error) failed++; }
        let sectionsFailed = 0;
        if (pending.length) {
          sectionsFailed = (await flushPending(r.data.id, pending)).failed.length;
          if (!sectionsFailed) clearPending("new");
        }
        const problems = [failed ? `${failed} image(s)` : "", sectionsFailed ? `${sectionsFailed} section(s) (open Content Sections to retry)` : ""].filter(Boolean);
        addToast(problems.length ? `Product created, but ${problems.join(" and ")} failed to save` : "Product created", problems.length ? "error" : "success");
        if (sectionsFailed) clearPending("new");
        router.replace(`/products/${r.data.id}/edit`);
        return;
      }
      const pr = await updateProduct(original.id, base);
      if (pr.error) { addToast(pr.error.message, "error"); return; }
      const errs: string[] = [];
      const keptVariantIds = new Set(v.variants.map((x) => x.id).filter(Boolean));
      for (const old of original.variants) if (old.isActive && !keptVariantIds.has(old.id)) { const r = await deleteVariant(original.id, old.id); if (r.error) errs.push(r.error.message); }
      for (const row of v.variants) { const r = row.id ? await updateVariant(original.id, row.id, variantBody(row)) : await createVariant(original.id, variantBody(row)); if (r.error) errs.push(`${row.sku}: ${r.error.message}`); }
      const keptImageIds = new Set(v.images.map((x) => x.id).filter(Boolean));
      for (const old of original.images) if (!keptImageIds.has(old.id)) { const r = await deleteImage(original.id, old.id); if (r.error) errs.push(r.error.message); }
      const reorder: { id: string; sortOrder: number }[] = [];
      for (const [i, img] of v.images.entries()) {
        if (img.id) reorder.push({ id: img.id, sortOrder: i });
        else { const r = await addImage(original.id, { url: img.url, altText: img.altText || undefined, sortOrder: i, mediaId: img.mediaId || null }); if (r.error) errs.push(r.error.message); }
      }
      if (reorder.length) { const r = await reorderImages(original.id, reorder); if (r.error) errs.push(r.error.message); }
      if (errs.length) addToast(`Saved with problems: ${errs.join("; ")}`, "error"); else addToast("Product saved", "success");
      window.location.reload();
    } finally {
      setSaving(false);
    }
  };

  const name = watch("name");
  const metaDesc = watch("metaDescription");
  const metaTitle = watch("metaTitle");
  const tabErr = (keys: (keyof Values)[]) => keys.some((k) => errors[k]);
  const flat = flattenCategories(cats.data ?? []);
  const selected = watch("categoryIds");

  return (
    <form onSubmit={handleSubmit(onSubmit, () => addToast("Please fix the highlighted fields", "error"))} noValidate>
      <Tabs defaultValue="basic">
        <TabsList>
          <TabsTrigger value="basic">Basic Info{tabErr(["name", "slug", "shortDescription"]) && " •"}</TabsTrigger>
          <TabsTrigger value="variants">Variants{tabErr(["variants"]) && " •"}</TabsTrigger>
          <TabsTrigger value="images">Images{tabErr(["images"]) && " •"}</TabsTrigger>
          <TabsTrigger value="seo">SEO</TabsTrigger>
          <TabsTrigger value="shipping">Shipping</TabsTrigger>
          <TabsTrigger value="sections">Content Sections{!product && pending.length > 0 ? ` (${pending.length})` : ""}</TabsTrigger>
        </TabsList>

        <TabsContent value="basic" className="card space-y-4 p-5">
          <Input label="Name" error={errors.name?.message} {...register("name", { onChange: (e) => { if (!slugTouched) setValue("slug", slugify(e.target.value), { shouldValidate: true }); } })} />
          <Input label="Slug" hint={name ? undefined : "Generated from the name"} error={errors.slug?.message} {...register("slug", { onChange: () => setSlugTouched(true) })} />
          <Textarea label="Short description" rows={2} error={errors.shortDescription?.message} {...register("shortDescription")} />
          <FormField label="Description"><Controller control={control} name="description" render={({ field }) => <RichTextEditor value={field.value} onChange={field.onChange} />} /></FormField>
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-zinc-700">Categories</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {flat.length === 0 && <p className="text-sm text-zinc-500">No categories yet.</p>}
              {flat.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm" style={{ paddingLeft: c.depth * 16 }}>
                  <input type="checkbox" className="accent-primary" checked={selected.includes(c.id)} onChange={(e) => setValue("categoryIds", e.target.checked ? [...selected, c.id] : selected.filter((x) => x !== c.id))} />{c.name}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-6">
            <Controller control={control} name="isFeatured" render={({ field }) => <Switch label="Featured" checked={field.value} onCheckedChange={field.onChange} />} />
            <Controller control={control} name="isActive" render={({ field }) => <Switch label="Active" checked={field.value} onCheckedChange={field.onChange} />} />
          </div>
        </TabsContent>

        <TabsContent value="variants" className="card space-y-4 p-5">
          {errors.variants?.root?.message || (typeof errors.variants?.message === "string" && errors.variants.message) ? <p role="alert" className="text-sm text-error">{errors.variants?.root?.message ?? errors.variants?.message}</p> : null}
          {variants.fields.map((f, i) => (
            <div key={f.id} className="rounded-xl border border-zinc-200 p-4">
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
                <Input label="Name" error={errors.variants?.[i]?.name?.message} {...register(`variants.${i}.name`)} />
                <Input label="SKU" error={errors.variants?.[i]?.sku?.message} {...register(`variants.${i}.sku`)} />
                <Input label="Price (₹)" inputMode="decimal" error={errors.variants?.[i]?.price?.message} {...register(`variants.${i}.price`)} />
                <Input label="Compare price (₹)" inputMode="decimal" error={errors.variants?.[i]?.comparePrice?.message} {...register(`variants.${i}.comparePrice`)} />
                <Input label="Cost price (₹)" inputMode="decimal" error={errors.variants?.[i]?.costPrice?.message} {...register(`variants.${i}.costPrice`)} />
                <Input label="Weight (g)" inputMode="decimal" error={errors.variants?.[i]?.weight?.message} {...register(`variants.${i}.weight`)} />
                <div className="flex items-end pb-2"><Controller control={control} name={`variants.${i}.isActive`} render={({ field }) => <Switch label="Active" checked={field.value} onCheckedChange={field.onChange} />} /></div>
                <div className="flex items-end justify-end pb-1"><Button variant="ghost" size="sm" disabled={variants.fields.length === 1} onClick={() => variants.remove(i)}><Trash2 className="h-4 w-4 text-error" /> Remove</Button></div>
              </div>
            </div>
          ))}
          <Button variant="outline" onClick={() => variants.append({ ...blankVariant, name: "" })}><Plus className="h-4 w-4" /> Add variant</Button>
          <p className="text-xs text-zinc-500">Stock is managed under Inventory. Removing a variant deactivates it.</p>
        </TabsContent>

        <TabsContent value="images" className="card space-y-4 p-5">
          {images.fields.length === 0 && <p className="text-sm text-zinc-500">No images yet. The first image is the main product image (thumbnail); add up to 4 more for the gallery.</p>}
          {images.fields.map((f, i) => (
            <div key={f.id} className="flex flex-wrap items-start gap-3 rounded-xl border border-zinc-200 p-3">
              <div className="min-w-0 flex-1"><Controller control={control} name={`images.${i}.url`} render={({ field }) => <MediaField label={i === 0 ? "Main image" : `Gallery image ${i}`} value={field.value ? { externalUrl: field.value } : {}} onChange={(v) => { field.onChange(v.media?.url ?? v.externalUrl ?? ""); setValue(`images.${i}.mediaId`, v.mediaId); }} error={errors.images?.[i]?.url?.message} />} /></div>
              <div className="w-full sm:w-56"><Input label="Alt text" {...register(`images.${i}.altText`)} /></div>
              <div className="flex items-end gap-1 pt-6">
                <Button variant="outline" size="icon" aria-label="Move up" disabled={i === 0} onClick={() => images.move(i, i - 1)}><ArrowUp className="h-4 w-4" /></Button>
                <Button variant="outline" size="icon" aria-label="Move down" disabled={i === images.fields.length - 1} onClick={() => images.move(i, i + 1)}><ArrowDown className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" aria-label="Remove image" onClick={() => images.remove(i)}><Trash2 className="h-4 w-4 text-error" /></Button>
              </div>
            </div>
          ))}
          {images.fields.length < MAX_PRODUCT_IMAGES
            ? <Button variant="outline" onClick={() => images.append({ url: "", altText: "" })}><Plus className="h-4 w-4" /> {images.fields.length === 0 ? "Add main image" : "Add gallery image"}</Button>
            : <p className="text-xs text-zinc-500">Maximum {MAX_PRODUCT_IMAGES} images (1 main + {MAX_PRODUCT_IMAGES - 1} gallery).</p>}
        </TabsContent>

        <TabsContent value="seo" className="card p-5">
          {original ? (
            <SeoPanel kind="product" id={original.id} name={original.name} descriptionSource={original.shortDescription ?? original.description ?? ""}
              initial={{ metaTitle: original.metaTitle ?? "", metaDescription: original.metaDescription ?? "", ogImage: original.ogImage ?? "", canonicalUrl: original.canonicalUrl ?? "", metaKeywords: original.metaKeywords ?? "", faqItems: original.faqItems }} />
          ) : (
            <div className="space-y-4">
              <Input label="Meta title" hint={`${metaTitle.length}/200`} error={errors.metaTitle?.message} {...register("metaTitle")} />
              <Textarea label="Meta description" rows={3} hint={`${metaDesc.length}/400 (≈155 recommended)`} error={errors.metaDescription?.message} {...register("metaDescription")} />
              <p className="text-xs text-zinc-500">Save the product first to add OG image, canonical URL and FAQ items.</p>
            </div>
          )}
        </TabsContent>
        <TabsContent value="shipping">
          {original ? <ProductDimensions productId={original.id} initial={original} /> : <p className="card p-5 text-sm text-zinc-500">Save the product first, then add its shipping dimensions here.</p>}
        </TabsContent>
        <TabsContent value="sections" className="card p-5">
          {product ? <ContentSectionsTab productId={product.id} productSlug={product.slug} /> : <PendingSectionsTab value={pending} onChange={setPending} />}
        </TabsContent>
      </Tabs>

      <RequireRole role={WRITE_ROLES}>
        <div className="mt-6 flex gap-3"><Button type="submit" loading={saving}>{original ? "Save changes" : "Create product"}</Button><Button variant="outline" disabled={saving} onClick={() => router.push("/products")}>Cancel</Button></div>
      </RequireRole>
    </form>
  );
}
