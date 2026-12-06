"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { listCategories } from "@/lib/api/categories";
import { createAd, getAd, PLACEMENTS, updateAd, type AdInput, type AdStatus, type AdType } from "@/lib/api/marketing";
import { listSegments } from "@/lib/api/segments";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import type { Category } from "@/types/api";

const flat = (cs: Category[]): Category[] => cs.flatMap((c) => [c, ...flat(c.children ?? [])]);
const num = (v: string) => (v === "" ? null : Number(v));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="card space-y-3 p-4"><h2 className="font-display text-base font-bold text-secondary">{title}</h2>{children}</section>;
}
function Multi({ label, options, value, onChange }: { label: string; options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-zinc-700">{label}</legend>
      {options.length === 0 ? <p className="text-xs text-zinc-500">None available.</p> : (
        <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
          {options.map((o) => { const on = value.includes(o.id); return (
            <button key={o.id} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}
              className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-primary bg-primary/10 text-primary" : "border-zinc-300 text-zinc-600"}`}>{o.name}</button>
          ); })}
        </div>
      )}
    </fieldset>
  );
}

export function SleepingAdForm({ id }: { id?: string }) {
  const router = useRouter();
  const { addToast } = useToast();
  const existing = useSWR(id ? ["ad", id] : null, () => unwrap(getAd(id as string)), { revalidateOnFocus: false });
  const cats = useSWR("ad-form-cats", () => unwrap(listCategories()), { revalidateOnFocus: false });
  const segs = useSWR("ad-form-segs", () => unwrap(listSegments()), { revalidateOnFocus: false });
  if (id && existing.isLoading) return <div className="space-y-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-96 w-full" /></div>;
  if (id && existing.error) return <p role="alert" className="text-error">{(existing.error as Error).message}</p>;
  return <Inner id={id} init={existing.data} cats={flat(cats.data ?? [])} segs={(segs.data ?? []).map((s) => ({ id: s.id, name: s.name }))} onDone={() => { addToast("Ad saved", "success"); router.push("/sleeping-ads"); }} />;
}

function Inner({ id, init, cats, segs, onDone }: { id?: string; init?: import("@/lib/api/marketing").SleepingAd; cats: Category[]; segs: { id: string; name: string }[]; onDone: () => void }) {
  const { addToast } = useToast();
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState({
    name: init?.name ?? "", adType: (init?.adType ?? "BANNER") as AdType, status: (init?.status ?? "SLEEPING") as AdStatus, imageUrl: init?.imageUrl ?? "", headline: init?.headline ?? "",
    subtext: init?.subtext ?? "", ctaText: init?.ctaText ?? "Shop Now", ctaUrl: init?.ctaUrl ?? "", backgroundColor: init?.backgroundColor ?? "#FF6B2C", badgeText: init?.badgeText ?? "",
    placements: init?.placements ?? [] as string[], targetCategoryIds: init?.targetCategoryIds ?? [] as string[], targetSegmentIds: init?.targetSegmentIds ?? [] as string[],
    targetNewVisitor: init?.targetNewVisitor ?? false, targetMinOrders: init?.targetMinOrders?.toString() ?? "", targetCartMin: init?.targetCartMin?.toString() ?? "",
    showAfterSeconds: String(init?.showAfterSeconds ?? 0), exitIntentOnly: init?.exitIntentOnly ?? false, maxPerSession: String(init?.maxPerSession ?? 1),
    priority: String(init?.priority ?? 0), weight: String(init?.weight ?? 100), startDate: toLocalInput(init?.startDate), endDate: toLocalInput(init?.endDate),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [errs, setErrs] = useState<Record<string, string>>({});

  const save = async () => {
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = "Name is required";
    if (!f.headline.trim()) e.headline = "Headline is required";
    if (!f.ctaUrl.trim()) e.ctaUrl = "CTA URL is required";
    if (!f.placements.length) e.placements = "Choose at least one placement";
    const pr = Number(f.priority), w = Number(f.weight);
    if (!(pr >= 0 && pr <= 100)) e.priority = "0–100";
    if (!(w >= 0 && w <= 200)) e.weight = "0–200";
    if (f.startDate && f.endDate && new Date(f.endDate) <= new Date(f.startDate)) e.endDate = "Must be after the start";
    setErrs(e);
    if (Object.keys(e).length) return;
    const body: AdInput = {
      name: f.name.trim(), adType: f.adType, status: f.status, imageUrl: f.imageUrl.trim() || null, headline: f.headline.trim(), subtext: f.subtext.trim() || null, ctaText: f.ctaText.trim() || "Shop Now",
      ctaUrl: f.ctaUrl.trim(), backgroundColor: f.backgroundColor || null, badgeText: f.badgeText.trim() || null, placements: f.placements, targetCategoryIds: f.targetCategoryIds, targetSegmentIds: f.targetSegmentIds,
      targetNewVisitor: f.targetNewVisitor, targetMinOrders: num(f.targetMinOrders), targetCartMin: num(f.targetCartMin), showAfterSeconds: Number(f.showAfterSeconds) || 0, exitIntentOnly: f.exitIntentOnly,
      maxPerSession: Number(f.maxPerSession) || 1, priority: pr, weight: w, startDate: f.startDate ? fromLocalInput(f.startDate) : null, endDate: f.endDate ? fromLocalInput(f.endDate) : null,
    };
    setSaving(true);
    const r = id ? await updateAd(id, body) : await createAd(body);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    onDone();
  };

  return (
    <div className="space-y-4">
      <PageHeader title={id ? "Edit sleeping ad" : "New sleeping ad"} actions={<Button loading={saving} onClick={() => void save()}>Save ad</Button>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Section title="Creative">
            <Input label="Internal name" value={f.name} error={errs.name} onChange={(e) => set("name", e.target.value)} />
            <div className="grid grid-cols-2 gap-3">
              <Select label="Type" value={f.adType} onChange={(e) => set("adType", e.target.value as AdType)}><option>BANNER</option><option>POPUP</option><option>SIDEBAR</option></Select>
              <Input label="Badge text" value={f.badgeText} maxLength={40} onChange={(e) => set("badgeText", e.target.value)} />
            </div>
            <Input label="Headline" value={f.headline} error={errs.headline} maxLength={150} onChange={(e) => set("headline", e.target.value)} />
            <Textarea label="Subtext" value={f.subtext} maxLength={300} onChange={(e) => set("subtext", e.target.value)} />
            <div className="grid grid-cols-2 gap-3">
              <Input label="CTA text" value={f.ctaText} onChange={(e) => set("ctaText", e.target.value)} />
              <Input label="CTA URL" value={f.ctaUrl} error={errs.ctaUrl} placeholder="/products" onChange={(e) => set("ctaUrl", e.target.value)} />
            </div>
            <Input label="Image URL" value={f.imageUrl} onChange={(e) => set("imageUrl", e.target.value)} />
            <label className="block text-sm font-medium text-zinc-700">Background colour<input type="color" value={f.backgroundColor || "#FF6B2C"} onChange={(e) => set("backgroundColor", e.target.value)} className="ml-3 h-8 w-14 align-middle" /></label>
          </Section>
          <Section title="Placement">
            <div className="flex flex-wrap gap-2">
              {PLACEMENTS.map((p) => (
                <label key={p} className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="accent-primary" checked={f.placements.includes(p)} onChange={(e) => set("placements", e.target.checked ? [...f.placements, p] : f.placements.filter((x) => x !== p))} />{p}</label>
              ))}
            </div>
            {errs.placements && <p role="alert" className="text-xs text-error">{errs.placements}</p>}
            <div className="grid grid-cols-3 gap-3">
              <Input label="Show after (sec)" type="number" min={0} value={f.showAfterSeconds} onChange={(e) => set("showAfterSeconds", e.target.value)} />
              <Input label="Max per session" type="number" min={1} value={f.maxPerSession} onChange={(e) => set("maxPerSession", e.target.value)} />
              <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" className="accent-primary" checked={f.exitIntentOnly} onChange={(e) => set("exitIntentOnly", e.target.checked)} />Exit intent only</label>
            </div>
          </Section>
          <Section title="Targeting">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-primary" checked={f.targetNewVisitor} onChange={(e) => set("targetNewVisitor", e.target.checked)} />New visitors only (no previous orders)</label>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Min. previous orders" type="number" min={0} value={f.targetMinOrders} hint="Logged-in customers only" onChange={(e) => set("targetMinOrders", e.target.value)} />
              <Input label="Min. cart value (cart placement)" type="number" min={0} value={f.targetCartMin} onChange={(e) => set("targetCartMin", e.target.value)} />
            </div>
            <Multi label="Categories" options={cats.map((c) => ({ id: c.id, name: c.name }))} value={f.targetCategoryIds} onChange={(v) => set("targetCategoryIds", v)} />
            <Multi label="Segments" options={segs} value={f.targetSegmentIds} onChange={(v) => set("targetSegmentIds", v)} />
          </Section>
          <Section title="Schedule & status">
            <div className="grid grid-cols-2 gap-3">
              <Input label="Start" type="datetime-local" value={f.startDate} onChange={(e) => set("startDate", e.target.value)} />
              <Input label="End" type="datetime-local" value={f.endDate} error={errs.endDate} onChange={(e) => set("endDate", e.target.value)} />
              <Input label="Priority (0–100)" type="number" value={f.priority} error={errs.priority} onChange={(e) => set("priority", e.target.value)} />
              <Input label="Weight (0–200)" type="number" value={f.weight} error={errs.weight} onChange={(e) => set("weight", e.target.value)} />
            </div>
            <Select label="Status" value={f.status} onChange={(e) => set("status", e.target.value as AdStatus)}>{["SLEEPING", "ACTIVE", "PAUSED", "ARCHIVED"].map((s) => <option key={s}>{s}</option>)}</Select>
          </Section>
        </div>
        <div className="lg:sticky lg:top-4 lg:self-start">
          <Section title="Live preview">
            <div className="overflow-hidden rounded-xl text-white" style={{ background: f.backgroundColor || "#FF6B2C" }}>
              {f.imageUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={f.imageUrl} alt="" className="h-32 w-full object-cover" />}
              <div className="space-y-1 p-4">
                {f.badgeText && <span className="inline-block rounded bg-white/25 px-2 py-0.5 text-[11px] font-bold uppercase">{f.badgeText}</span>}
                <p className="font-display text-xl font-extrabold">{f.headline || "Your headline"}</p>
                {f.subtext && <p className="text-sm opacity-90">{f.subtext}</p>}
                <span className="mt-2 inline-block rounded-lg bg-white px-4 py-2 text-sm font-bold text-secondary">{f.ctaText || "Shop Now"}</span>
              </div>
            </div>
            <p className="text-xs text-zinc-500">{f.adType === "POPUP" ? "Shown as a 400px modal." : "Shown inline on the page."}</p>
          </Section>
        </div>
      </div>
    </div>
  );
}
