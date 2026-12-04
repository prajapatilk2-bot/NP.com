"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { FormField, Input, Select, Textarea } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { createCreative, CREATIVE_STATUSES, CREATIVE_TYPES, CTA_OPTIONS, getCreative, PLATFORMS, updateCreative, type AdPlatform, type CreativeInput, type CreativeStatus, type CreativeType } from "@/lib/api/advertising";
import { unwrap } from "@/lib/api/client";
import { listCategories } from "@/lib/api/categories";
import { listCoupons } from "@/lib/api/coupons";
import { listProducts } from "@/lib/api/products";
import { fromLocalInput, statusLabel, toLocalInput } from "@/lib/format";
import { MIN_IMPRESSIONS } from "@/lib/constants";
import type { Category } from "@/types/api";
import { PerformanceCards, platformLabel } from "./shared";

const flat = (cs: Category[], depth = 0): { id: string; name: string }[] => cs.flatMap((c) => [{ id: c.id, name: `${"— ".repeat(depth)}${c.name}` }, ...flat(c.children ?? [], depth + 1)]);
const URL_RE = /^(https?:\/\/\S+|\/\S*)$/;

export function CreativeForm({ id }: { id?: string }) {
  const router = useRouter();
  const { addToast } = useToast();
  const existing = useSWR(id ? ["ad-creative", id] : null, () => unwrap(getCreative(id as string)), { revalidateOnFocus: false });
  const products = useSWR("ad-products", () => unwrap(listProducts({ limit: 100 })), { revalidateOnFocus: false });
  const categories = useSWR("ad-categories", () => unwrap(listCategories()), { revalidateOnFocus: false });
  const coupons = useSWR("ad-coupons", () => unwrap(listCoupons({ limit: 100, isActive: true })), { revalidateOnFocus: false });

  const [f, setF] = useState({ name: "", type: "IMAGE" as CreativeType, status: "DRAFT" as CreativeStatus, headline: "", body: "", cta: "Shop Now", imageUrl: "", videoUrl: "", thumbnailUrl: "", landingPageUrl: "", targetAudienceDescription: "", productId: "", categoryId: "", offerId: "", platforms: [] as AdPlatform[], priority: 50, isActive: true, startsAt: "", endsAt: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    const c = existing.data; if (!c) return;
    setF({ name: c.name, type: c.type, status: c.status, headline: c.headline ?? "", body: c.body ?? "", cta: c.cta ?? "", imageUrl: c.imageUrl ?? "", videoUrl: c.videoUrl ?? "", thumbnailUrl: c.thumbnailUrl ?? "", landingPageUrl: c.landingPageUrl ?? "", targetAudienceDescription: c.targetAudienceDescription ?? "", productId: c.productId ?? "", categoryId: c.categoryId ?? "", offerId: c.offerId ?? "", platforms: c.platforms, priority: c.priority, isActive: c.isActive, startsAt: toLocalInput(c.startsAt), endsAt: toLocalInput(c.endsAt) });
  }, [existing.data]);

  const togglePlatform = (p: AdPlatform) => set("platforms", f.platforms.includes(p) ? f.platforms.filter((x) => x !== p) : [...f.platforms, p]);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = "Name is required";
    for (const k of ["imageUrl", "videoUrl", "thumbnailUrl", "landingPageUrl"] as const) if (f[k] && !URL_RE.test(f[k])) e[k] = "Use an http(s) URL or a path starting with /";
    if (f.type === "VIDEO" && !f.videoUrl) e.videoUrl = "A video creative needs a video URL";
    if (f.startsAt && f.endsAt && new Date(f.endsAt) <= new Date(f.startsAt)) e.endsAt = "End must be after start";
    setErrors(e); return !Object.keys(e).length;
  };

  const save = async () => {
    if (!validate()) { addToast("Fix the highlighted fields", "error"); return; }
    setSaving(true);
    const nul = (v: string) => (id ? (v.trim() || null) : (v.trim() || undefined));
    const body: CreativeInput = {
      name: f.name.trim(), type: f.type, status: f.status, headline: nul(f.headline), body: nul(f.body), cta: nul(f.cta), imageUrl: nul(f.imageUrl), videoUrl: nul(f.videoUrl), thumbnailUrl: nul(f.thumbnailUrl),
      landingPageUrl: nul(f.landingPageUrl), targetAudienceDescription: nul(f.targetAudienceDescription), productId: nul(f.productId), categoryId: nul(f.categoryId), offerId: nul(f.offerId),
      platforms: f.platforms, priority: f.priority, isActive: f.isActive,
      startsAt: id ? (fromLocalInput(f.startsAt) ?? null) : fromLocalInput(f.startsAt), endsAt: id ? (fromLocalInput(f.endsAt) ?? null) : fromLocalInput(f.endsAt),
    };
    const r = id ? await updateCreative(id, body) : await createCreative(body);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast(id ? "Creative saved" : "Creative created", "success");
    router.push("/advertising/library");
  };

  if (id && existing.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-96 w-full" /></div>;
  if (id && existing.error) return <p role="alert" className="text-error">{(existing.error as Error).message}</p>;

  const perf = existing.data?.performance;
  const preview = f.type === "VIDEO" ? f.thumbnailUrl || f.imageUrl : f.imageUrl;
  return (
    <>
      <PageHeader title={id ? "Edit creative" : "Create creative"} actions={<><Button variant="outline" onClick={() => router.push("/advertising/library")} disabled={saving}>Cancel</Button><Button onClick={save} loading={saving}>{id ? "Save changes" : "Create creative"}</Button></>} />
      <Tabs defaultValue="content">
        <TabsList><TabsTrigger value="content">Content</TabsTrigger><TabsTrigger value="targeting">Targeting</TabsTrigger><TabsTrigger value="schedule">Schedule</TabsTrigger>{id && <TabsTrigger value="performance">Performance</TabsTrigger>}</TabsList>

        <TabsContent value="content" className="grid gap-6 lg:grid-cols-3">
          <div className="card space-y-4 p-5 lg:col-span-2">
            <Input label="Name *" value={f.name} maxLength={150} error={errors.name} onChange={(e) => set("name", e.target.value)} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Type" value={f.type} onChange={(e) => set("type", e.target.value as CreativeType)}>{CREATIVE_TYPES.map((t) => <option key={t} value={t}>{statusLabel(t)}</option>)}</Select>
              <Select label="Status" value={f.status} onChange={(e) => set("status", e.target.value as CreativeStatus)}>{CREATIVE_STATUSES.map((t) => <option key={t} value={t}>{statusLabel(t)}</option>)}</Select>
            </div>
            <Input label="Headline" value={f.headline} maxLength={200} onChange={(e) => set("headline", e.target.value)} />
            <Textarea label="Body" rows={4} value={f.body} maxLength={2000} onChange={(e) => set("body", e.target.value)} />
            <Select label="CTA" value={f.cta} onChange={(e) => set("cta", e.target.value)}><option value="">None</option>{CTA_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}{f.cta && !CTA_OPTIONS.includes(f.cta) && <option value={f.cta}>{f.cta}</option>}</Select>
            <Input label="Image URL" value={f.imageUrl} placeholder="https://… or /images/…" error={errors.imageUrl} onChange={(e) => set("imageUrl", e.target.value)} />
            {f.type !== "IMAGE" && <Input label={f.type === "VIDEO" ? "Video URL *" : "Video URL"} value={f.videoUrl} error={errors.videoUrl} onChange={(e) => set("videoUrl", e.target.value)} />}
            <Input label="Thumbnail URL" value={f.thumbnailUrl} error={errors.thumbnailUrl} onChange={(e) => set("thumbnailUrl", e.target.value)} />
            <Input label="Landing page URL" value={f.landingPageUrl} placeholder="/products/…" error={errors.landingPageUrl} hint="Campaign parameters are appended automatically when the ad is served." onChange={(e) => set("landingPageUrl", e.target.value)} />
          </div>
          <aside className="card h-fit p-5">
            <p className="mb-3 text-sm font-semibold text-secondary">Preview</p>
            <div className="overflow-hidden rounded-xl border bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {preview ? <img src={preview} alt="" className="aspect-video w-full object-cover" /> : <div className="flex aspect-video items-center justify-center bg-zinc-100 text-xs text-zinc-400">No image</div>}
              <div className="space-y-1 p-3"><p className="font-semibold text-secondary">{f.headline || "Headline"}</p><p className="line-clamp-3 text-sm text-zinc-600">{f.body || "Body text"}</p>{f.cta && <span className="mt-2 inline-block rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-white">{f.cta}</span>}</div>
            </div>
          </aside>
        </TabsContent>

        <TabsContent value="targeting" className="card max-w-3xl space-y-5 p-5">
          <FormField label="Platforms" hint="Leave empty to allow every platform the campaign runs on.">
            <div className="flex flex-wrap gap-3">{PLATFORMS.map((p) => <label key={p} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-primary" checked={f.platforms.includes(p)} onChange={() => togglePlatform(p)} />{platformLabel(p)}</label>)}</div>
          </FormField>
          <div className="grid gap-4 sm:grid-cols-3">
            <Select label="Product" value={f.productId} onChange={(e) => set("productId", e.target.value)}><option value="">None</option>{(products.data?.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
            <Select label="Category" value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}><option value="">None</option>{flat(categories.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
            <Select label="Offer (coupon)" value={f.offerId} onChange={(e) => set("offerId", e.target.value)}><option value="">None</option>{(coupons.data?.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</Select>
          </div>
          <Textarea label="Target audience description" rows={3} value={f.targetAudienceDescription} maxLength={1000} onChange={(e) => set("targetAudienceDescription", e.target.value)} />
          <FormField label={`Priority: ${f.priority}`} hint="1–100. Higher priority is served more often until there is enough CTR data (100+ impressions) to weight by.">
            <input type="range" min={1} max={100} value={f.priority} onChange={(e) => set("priority", Number(e.target.value))} className="w-full accent-primary" aria-label="Priority" />
          </FormField>
        </TabsContent>

        <TabsContent value="schedule" className="card max-w-3xl space-y-5 p-5">
          <Switch checked={f.isActive} onCheckedChange={(v) => set("isActive", v)} label="Active (eligible to be served)" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input type="datetime-local" label="Starts at" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
            <Input type="datetime-local" label="Ends at" value={f.endsAt} error={errors.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
          </div>
          <p className="text-xs text-zinc-500">Leave both empty to run with no schedule limits.</p>
        </TabsContent>

        {id && <TabsContent value="performance"><PerformanceCards perf={perf} loading={existing.isLoading} />{perf && perf.hasData && <p className="mt-3 text-sm text-zinc-600">Conversion rate {perf.conversionRate.toFixed(2)}%</p>}{perf && !perf.hasData && <div className="card mt-4 p-5 text-sm text-zinc-600">Insufficient data (&lt; {MIN_IMPRESSIONS} impressions). Rates are not shown until this creative has been served enough.</div>}</TabsContent>}
      </Tabs>
    </>
  );
}
