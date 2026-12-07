"use client";

import { Plus, Star, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { listProducts } from "@/lib/api/products";
import { getSettings } from "@/lib/api/settings";
import { approveTestimonial, createTestimonial, getTestimonial, rejectTestimonial, updateTestimonial, type TestimonialInput, type TestimonialType } from "@/lib/api/testimonials";
import { cn } from "@/lib/cn";
import { parseVideoUrl, youtubeThumb } from "@/lib/video";
import { TestimonialPreview } from "./TestimonialPreview";

const TYPES: [TestimonialType, string][] = [["WRITTEN", "Written"], ["IMAGE", "Image"], ["VIDEO", "Video"], ["MIXED", "Mixed (text + images)"]];
const MAX_IMAGES = 5;

export function TestimonialForm({ id }: { id?: string }) {
  const router = useRouter();
  const { addToast } = useToast();
  const existing = useSWR(id ? ["testimonial", id] : null, () => unwrap(getTestimonial(id!)), { revalidateOnFocus: false });
  const settings = useSWR("settings", () => unwrap(getSettings()), { revalidateOnFocus: false });
  const [f, setF] = useState({
    type: "WRITTEN" as TestimonialType, customerName: "", customerHandle: "", customerLocation: "", customerAvatarUrl: "", rating: 5, title: "", body: "",
    imageUrls: [""], videoUrl: "", videoThumbnailUrl: "", productId: "", productName: "", adminNote: "", status: "PENDING" as "PENDING" | "APPROVED" | "REJECTED",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirmReject, setConfirmReject] = useState(false);
  const [prodQ, setProdQ] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    const t = existing.data;
    if (!t) return;
    setF({
      type: t.type, customerName: t.customerName, customerHandle: t.customerHandle ?? "", customerLocation: t.customerLocation ?? "", customerAvatarUrl: t.customerAvatarUrl ?? "",
      rating: t.rating, title: t.title ?? "", body: t.body ?? "", imageUrls: t.imageUrls.length ? t.imageUrls : [""], videoUrl: t.videoUrl ?? "", videoThumbnailUrl: t.videoThumbnailUrl ?? "",
      productId: t.productId ?? "", productName: t.product?.name ?? "", adminNote: t.adminNote ?? "", status: t.status,
    });
  }, [existing.data]);

  const products = useSWR(prodQ.trim().length >= 2 ? ["tprod", prodQ] : null, async () => (await listProducts({ search: prodQ.trim(), limit: 8 })).data?.data ?? [], { revalidateOnFocus: false });

  const video = f.videoUrl ? parseVideoUrl(f.videoUrl) : null;
  const derivedThumb = video?.provider === "youtube" && video.id ? youtubeThumb(video.id) : null;
  const showText = f.type === "WRITTEN" || f.type === "MIXED", showImages = f.type === "IMAGE" || f.type === "MIXED", showVideo = f.type === "VIDEO";
  const minRating = Number(settings.data?.["testimonial.min_rating_to_feature"] || 4), days = Number(settings.data?.["testimonial.homepage_days"] || 7);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!f.customerName.trim()) e.customerName = "Customer name is required";
    if (f.type === "WRITTEN" && !f.body.trim()) e.body = "Text is required for a written testimonial";
    if (f.type === "MIXED" && !f.body.trim()) e.body = "Text is required for a mixed testimonial";
    if (showImages && f.imageUrls.filter((u) => u.trim()).length === 0) e.imageUrls = "Add at least one image URL";
    if (showVideo && !f.videoUrl.trim()) e.videoUrl = "Video URL is required";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const payload = (): TestimonialInput => ({
    type: f.type, customerName: f.customerName.trim(), customerHandle: f.customerHandle.trim() || null, customerLocation: f.customerLocation.trim() || null, customerAvatarUrl: f.customerAvatarUrl.trim() || null,
    rating: f.rating, title: showText ? f.title.trim() || null : null, body: showText || f.type === "IMAGE" ? f.body.trim() || null : null,
    imageUrls: showImages ? f.imageUrls.map((u) => u.trim()).filter(Boolean) : [], videoUrl: showVideo ? f.videoUrl.trim() || null : null,
    ...(showVideo && f.videoThumbnailUrl.trim() ? { videoThumbnailUrl: f.videoThumbnailUrl.trim() } : {}),
    productId: f.productId || null, adminNote: f.adminNote.trim() || null, status: f.status,
  });

  const save = async () => {
    if (!validate()) return;
    setSaving(true);
    const body = payload();
    const r = id ? await updateTestimonial(id, body) : await createTestimonial(body);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast(id ? "Testimonial saved" : "Testimonial created", "success");
    router.push("/testimonials");
  };
  const quick = async (fn: typeof approveTestimonial, msg: string) => {
    if (!id) return;
    const r = await fn(id);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast(msg, "success"); await existing.mutate();
  };

  if (id && existing.isLoading) return <div className="space-y-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-96 w-full" /></div>;
  if (id && existing.error) return <p role="alert" className="text-error">{(existing.error as Error).message}</p>;

  return (
    <RequireRole role={WRITE_ROLES} fallback={<p className="text-zinc-500">You don’t have access to edit testimonials.</p>}>
      <PageHeader title={id ? "Edit testimonial" : "New testimonial"} subtitle="Fill in the content on the left; the card preview updates as you type."
        actions={<>
          {id && existing.data && <StatusBadge status={existing.data.status} />}
          {id && <Button size="sm" onClick={() => void quick(approveTestimonial, "Approved")}>Approve</Button>}
          {id && <Button size="sm" variant="outline" onClick={() => setConfirmReject(true)}>Reject</Button>}
          <Button variant="outline" asChild><Link href="/testimonials">Cancel</Link></Button>
          <Button loading={saving} onClick={() => void save()}>{id ? "Save changes" : "Create testimonial"}</Button>
        </>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-4 p-5" aria-label="Content">
          <h2 className="font-display text-lg font-bold text-secondary">Content</h2>
          <Select label="Type" value={f.type} onChange={(e) => set("type", e.target.value as TestimonialType)}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          {showText && <Input label="Title (optional)" value={f.title} maxLength={255} onChange={(e) => set("title", e.target.value)} />}
          {(showText || f.type === "IMAGE") && <Textarea label={f.type === "IMAGE" ? "Caption (optional)" : "Body"} rows={5} value={f.body} maxLength={5000} error={errors.body} onChange={(e) => set("body", e.target.value)} />}
          {showImages && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-zinc-700">Image URLs</p>
              {f.imageUrls.map((u, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input aria-label={`Image URL ${i + 1}`} value={u} placeholder="https://…" onChange={(e) => set("imageUrls", f.imageUrls.map((x, j) => (j === i ? e.target.value : x)))} className="h-10 w-full rounded-lg border border-zinc-300 px-3 text-sm" />
                  <Button variant="outline" size="icon" aria-label={`Remove image ${i + 1}`} onClick={() => set("imageUrls", f.imageUrls.length > 1 ? f.imageUrls.filter((_, j) => j !== i) : [""])}><X className="h-4 w-4" aria-hidden /></Button>
                </div>
              ))}
              {f.imageUrls.length < MAX_IMAGES && <Button variant="outline" size="sm" onClick={() => set("imageUrls", [...f.imageUrls, ""])}><Plus className="h-4 w-4" aria-hidden /> Add image URL</Button>}
              {errors.imageUrls && <p role="alert" className="text-xs text-error">{errors.imageUrls}</p>}
              <p className="text-xs text-zinc-500">Tip: upload images to Cloudinary, then paste the URLs here.</p>
            </div>
          )}
          {showVideo && (
            <div className="space-y-2">
              <Input label="Video URL" value={f.videoUrl} placeholder="YouTube, Vimeo or a direct .mp4 link" error={errors.videoUrl} onChange={(e) => set("videoUrl", e.target.value)} />
              {video && <p className="text-xs text-zinc-500">{video.provider === "youtube" ? "YouTube video detected — thumbnail is derived automatically." : video.provider === "vimeo" ? "Vimeo video detected — the thumbnail is fetched when you save." : "Direct video link — add a thumbnail URL below if you want one."}</p>}
              <Input label="Thumbnail URL (optional override)" value={f.videoThumbnailUrl} onChange={(e) => set("videoThumbnailUrl", e.target.value)} />
              {(f.videoThumbnailUrl || derivedThumb) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={f.videoThumbnailUrl || derivedThumb!} alt="Video thumbnail preview" referrerPolicy="no-referrer" className="aspect-video w-full max-w-xs rounded-lg object-cover" />
              )}
            </div>
          )}
        </section>
        <div className="space-y-6">
          <section className="card space-y-4 p-5" aria-label="Details">
            <h2 className="font-display text-lg font-bold text-secondary">Details</h2>
            <Input label="Customer name" value={f.customerName} maxLength={120} error={errors.customerName} onChange={(e) => set("customerName", e.target.value)} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Handle / title" value={f.customerHandle} placeholder="@username or Verified Buyer" maxLength={120} onChange={(e) => set("customerHandle", e.target.value)} />
              <Input label="Location" value={f.customerLocation} placeholder="Mumbai, India" maxLength={120} onChange={(e) => set("customerLocation", e.target.value)} />
            </div>
            <Input label="Avatar URL (optional)" value={f.customerAvatarUrl} onChange={(e) => set("customerAvatarUrl", e.target.value)} />
            <div>
              <p className="mb-1 text-sm font-medium text-zinc-700">Rating</p>
              <div className="flex gap-1" role="radiogroup" aria-label="Star rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={f.rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => set("rating", n)}><Star className={cn("h-7 w-7", n <= f.rating ? "fill-amber-400 text-amber-400" : "text-zinc-300")} aria-hidden /></button>
                ))}
              </div>
            </div>
            <div>
              <Input label="Link to product (optional)" value={f.productId ? f.productName : prodQ} placeholder="Search products…" readOnly={!!f.productId} onChange={(e) => setProdQ(e.target.value)} />
              {f.productId ? <button type="button" className="mt-1 text-xs font-semibold text-primary hover:underline" onClick={() => { setF((x) => ({ ...x, productId: "", productName: "" })); setProdQ(""); }}>Clear product</button>
                : products.data && products.data.length > 0 && (
                  <ul className="mt-1 divide-y rounded-lg border border-zinc-200 text-sm" aria-label="Product results">
                    {products.data.map((p) => <li key={p.id}><button type="button" className="w-full px-3 py-2 text-left hover:bg-zinc-50" onClick={() => { setF((x) => ({ ...x, productId: p.id, productName: p.name })); setProdQ(""); }}>{p.name}</button></li>)}
                  </ul>
                )}
            </div>
            <Textarea label="Admin note (internal)" rows={2} value={f.adminNote} maxLength={1000} onChange={(e) => set("adminNote", e.target.value)} />
            <Select label="Status" value={f.status} onChange={(e) => set("status", e.target.value as typeof f.status)}>
              <option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option>
            </Select>
            {f.status === "APPROVED" && f.rating >= minRating && <p className="rounded-lg bg-success/10 p-2 text-xs text-green-800">Will be featured on the homepage for {days} day{days === 1 ? "" : "s"}.</p>}
            {f.status === "APPROVED" && f.rating < minRating && <p className="rounded-lg bg-zinc-50 p-2 text-xs text-zinc-600">Below {minRating}★ — approved, but not auto-featured. You can still pin it.</p>}
          </section>
          <section aria-label="Preview"><h2 className="mb-2 font-display text-lg font-bold text-secondary">Preview</h2>
            <TestimonialPreview t={{ type: f.type, source: existing.data?.source ?? "MANUAL", customerName: f.customerName, customerHandle: f.customerHandle || null, customerLocation: f.customerLocation || null, customerAvatarUrl: f.customerAvatarUrl || null, rating: f.rating, title: showText ? f.title || null : null, body: f.body || null, imageUrls: f.imageUrls, videoUrl: f.videoUrl || null, videoThumbnailUrl: f.videoThumbnailUrl || null, productName: f.productName || null }} />
          </section>
        </div>
      </div>
      <ConfirmDialog open={confirmReject} onOpenChange={setConfirmReject} title="Reject this testimonial?" description="It is removed from the homepage immediately." confirmLabel="Reject" destructive onConfirm={() => quick(rejectTestimonial, "Rejected")} />
    </RequireRole>
  );
}
