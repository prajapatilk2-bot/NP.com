"use client";

import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { FormField, Input, Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { ATTRIBUTION_MODELS, createCampaign, getAudiencePreview, getCampaign, listCreatives, OBJECTIVES, PLATFORMS, updateCampaign, type AdPlatform, type AttributionModel, type CampaignInput, type CampaignObjective, type Creative } from "@/lib/api/advertising";
import { unwrap } from "@/lib/api/client";
import { listSegments } from "@/lib/api/segments";
import { fromLocalInput, statusLabel, toLocalInput } from "@/lib/format";
import { platformLabel } from "./shared";

const num = (v: string) => (v.trim() === "" ? undefined : Number(v));

export function CampaignForm({ id }: { id?: string }) {
  const router = useRouter();
  const { addToast } = useToast();
  const existing = useSWR(id ? ["ad-campaign", id] : null, () => unwrap(getCampaign(id as string)), { revalidateOnFocus: false });
  const segments = useSWR("ad-segments", () => unwrap(listSegments()), { revalidateOnFocus: false });
  const creatives = useSWR("ad-active-creatives", () => unwrap(listCreatives({ status: "ACTIVE", limit: 100 })), { revalidateOnFocus: false });
  const preview = useSWR(id ? ["ad-audience", id, existing.data?.segmentId ?? ""] : null, () => unwrap(getAudiencePreview(id as string)), { revalidateOnFocus: false });

  const [f, setF] = useState({ name: "", objective: "CONVERSIONS" as CampaignObjective, segmentId: "", platforms: [] as AdPlatform[], dailyBudget: "", totalBudget: "", startsAt: "", endsAt: "", maxImpressionsPerUser: "10", frequencyWindowDays: "7", attributionModel: "LAST_CLICK" as AttributionModel, attributionWindowDays: "7" });
  const [selected, setSelected] = useState<string[]>([]); // ordered creative ids
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    const c = existing.data; if (!c) return;
    setF({ name: c.name, objective: c.objective, segmentId: c.segmentId ?? "", platforms: c.platforms, dailyBudget: c.dailyBudget ?? "", totalBudget: c.totalBudget ?? "", startsAt: toLocalInput(c.startsAt), endsAt: toLocalInput(c.endsAt), maxImpressionsPerUser: String(c.maxImpressionsPerUser), frequencyWindowDays: String(c.frequencyWindowDays), attributionModel: c.attributionModel, attributionWindowDays: String(c.attributionWindowDays) });
    setSelected(c.creatives.map((x) => x.id));
  }, [existing.data]);

  const pool = new Map<string, Creative>();
  for (const c of creatives.data?.data ?? []) pool.set(c.id, c);
  for (const c of existing.data?.creatives ?? []) if (!pool.has(c.id)) pool.set(c.id, c); // keep already-attached creatives visible even if no longer ACTIVE
  const eligible = [...pool.values()].filter((c) => !selected.includes(c.id) && (!f.platforms.length || !c.platforms.length || c.platforms.some((p) => f.platforms.includes(p))));
  const move = (i: number, d: -1 | 1) => setSelected((s) => { const n = [...s]; const j = i + d; if (j < 0 || j >= n.length) return s; const a = n[i], b = n[j]; if (a === undefined || b === undefined) return s; n[i] = b; n[j] = a; return n; });
  const togglePlatform = (p: AdPlatform) => set("platforms", f.platforms.includes(p) ? f.platforms.filter((x) => x !== p) : [...f.platforms, p]);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = "Name is required";
    const d = num(f.dailyBudget), t = num(f.totalBudget);
    if ((d != null && (Number.isNaN(d) || d < 0)) || (t != null && (Number.isNaN(t) || t < 0))) e.budget = "Budgets must be zero or more";
    else if (d != null && t != null && d > t) e.budget = "Daily budget cannot exceed total budget";
    if (f.startsAt && f.endsAt && new Date(f.endsAt) <= new Date(f.startsAt)) e.endsAt = "End must be after start";
    const m = Number(f.maxImpressionsPerUser); if (!Number.isInteger(m) || m < 1 || m > 1000) e.max = "1–1000";
    const w = Number(f.frequencyWindowDays); if (!Number.isInteger(w) || w < 1 || w > 365) e.window = "1–365 days";
    const a = Number(f.attributionWindowDays); if (!Number.isInteger(a) || a < 1 || a > 90) e.attr = "1–90 days";
    setErrors(e); return !Object.keys(e).length;
  };

  const save = async () => {
    if (!validate()) { addToast("Fix the highlighted fields", "error"); return; }
    setSaving(true);
    const body: CampaignInput = {
      name: f.name.trim(), objective: f.objective, platforms: f.platforms, creativeIds: selected,
      maxImpressionsPerUser: Number(f.maxImpressionsPerUser), frequencyWindowDays: Number(f.frequencyWindowDays), attributionModel: f.attributionModel, attributionWindowDays: Number(f.attributionWindowDays),
      ...(id
        ? { segmentId: f.segmentId || null, dailyBudget: num(f.dailyBudget) ?? null, totalBudget: num(f.totalBudget) ?? null, startsAt: fromLocalInput(f.startsAt) ?? null, endsAt: fromLocalInput(f.endsAt) ?? null }
        : { segmentId: f.segmentId || undefined, dailyBudget: num(f.dailyBudget), totalBudget: num(f.totalBudget), startsAt: fromLocalInput(f.startsAt), endsAt: fromLocalInput(f.endsAt) }),
    };
    const r = id ? await updateCampaign(id, body) : await createCampaign(body);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast(id ? "Campaign saved" : "Campaign created as draft", "success");
    router.push(`/advertising/campaigns/${r.data.id}`);
  };

  if (id && existing.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-96 w-full" /></div>;
  if (id && existing.error) return <p role="alert" className="text-error">{(existing.error as Error).message}</p>;

  const segName = segments.data?.find((s) => s.id === f.segmentId)?.name;
  return (
    <>
      <PageHeader title={id ? "Edit campaign" : "Create campaign"} subtitle={id ? undefined : "Campaigns start as drafts. Activate from the campaign page once creatives are attached."} actions={<><Button variant="outline" onClick={() => router.back()} disabled={saving}>Cancel</Button><Button onClick={save} loading={saving}>{id ? "Save changes" : "Create campaign"}</Button></>} />
      <Tabs defaultValue="setup">
        <TabsList><TabsTrigger value="setup">Setup</TabsTrigger><TabsTrigger value="audience">Audience</TabsTrigger><TabsTrigger value="creatives">Creatives</TabsTrigger><TabsTrigger value="budget">Budget &amp; Schedule</TabsTrigger><TabsTrigger value="settings">Settings</TabsTrigger></TabsList>

        <TabsContent value="setup" className="card max-w-3xl space-y-5 p-5">
          <Input label="Campaign name *" value={f.name} maxLength={150} error={errors.name} onChange={(e) => set("name", e.target.value)} />
          <Select label="Objective" value={f.objective} onChange={(e) => set("objective", e.target.value as CampaignObjective)}>{OBJECTIVES.map((o) => <option key={o} value={o}>{statusLabel(o)}</option>)}</Select>
          <FormField label="Platforms" hint="Leave empty to run on every platform.">
            <div className="flex flex-wrap gap-3">{PLATFORMS.map((p) => <label key={p} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-primary" checked={f.platforms.includes(p)} onChange={() => togglePlatform(p)} />{platformLabel(p)}</label>)}</div>
          </FormField>
        </TabsContent>

        <TabsContent value="audience" className="card max-w-3xl space-y-4 p-5">
          <Select label="Segment" value={f.segmentId} onChange={(e) => set("segmentId", e.target.value)} hint="Choose who sees this campaign. No segment = everyone.">
            <option value="">Everyone (no segment)</option>{(segments.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.memberCount} members){s.isAutoManaged ? " · Auto-managed" : ""}</option>)}
          </Select>
          {segments.isLoading && <Skeleton className="h-4 w-48" />}
          {segments.data && segments.data.length === 0 && <p className="text-sm text-zinc-500">No segments yet — create one under Segments first.</p>}
          <div className="rounded-lg bg-zinc-50 p-4 text-sm">
            <p className="font-semibold text-secondary">Estimated audience size</p>
            {!id ? <p className="mt-1 text-zinc-500">Save the campaign to see an estimate for {segName ? `“${segName}”` : "its audience"}.</p>
              : preview.isLoading ? <Skeleton className="mt-2 h-6 w-40" />
              : preview.error ? <p className="mt-1 text-error">{(preview.error as Error).message}</p>
              : preview.data?.hasAudience ? <p className="mt-1 text-2xl font-extrabold text-secondary">{preview.data.estimated.toLocaleString("en-IN")} <span className="text-sm font-normal text-zinc-500">of {preview.data.totalCustomers.toLocaleString("en-IN")} customers{preview.data.exact ? "" : " (sampled estimate)"}</span></p>
              : <p className="mt-1 text-zinc-500">{preview.data?.message}</p>}
            {id && f.segmentId !== (existing.data?.segmentId ?? "") && <p className="mt-1 text-xs text-amber-700">Save to refresh the estimate for the newly chosen segment.</p>}
          </div>
          <p className="text-xs text-zinc-500">Customers who have purchased will be excluded automatically.</p>
        </TabsContent>

        <TabsContent value="creatives" className="grid gap-6 lg:grid-cols-2">
          <div className="card p-5">
            <p className="mb-3 text-sm font-semibold text-secondary">Attached ({selected.length}) — served in this order of preference</p>
            {selected.length === 0 ? <p className="text-sm text-zinc-500">No creatives attached. Add some from the list.</p> : (
              <ul className="space-y-2">{selected.map((cid, i) => { const c = pool.get(cid); return (
                <li key={cid} className="flex items-center gap-3 rounded-lg border p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {c?.thumbnailUrl ?? c?.imageUrl ? <img src={(c?.thumbnailUrl ?? c?.imageUrl) as string} alt="" className="h-12 w-12 rounded object-cover" /> : <span className="h-12 w-12 rounded bg-zinc-100" />}
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-secondary">{c?.name ?? cid}</p><p className="truncate text-xs text-zinc-500">{c?.headline ?? statusLabel(c?.type ?? "")}{c && c.status !== "ACTIVE" ? ` · ${statusLabel(c.status)}` : ""}</p></div>
                  <Button variant="ghost" size="sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="sm" aria-label="Move down" disabled={i === selected.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="sm" aria-label="Remove" onClick={() => setSelected((s) => s.filter((x) => x !== cid))}><X className="h-4 w-4" /></Button>
                </li>); })}</ul>
            )}
          </div>
          <div className="card p-5">
            <p className="mb-3 text-sm font-semibold text-secondary">Active creatives{f.platforms.length ? " for the chosen platforms" : ""}</p>
            {creatives.isLoading ? <div className="space-y-2"><Skeleton className="h-14" /><Skeleton className="h-14" /></div> : eligible.length === 0 ? <p className="text-sm text-zinc-500">No more active creatives match. Create or activate creatives in the Ad Library.</p> : (
              <ul className="max-h-[28rem] space-y-2 overflow-y-auto">{eligible.map((c) => (
                <li key={c.id} className="flex items-center gap-3 rounded-lg border p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {c.thumbnailUrl ?? c.imageUrl ? <img src={(c.thumbnailUrl ?? c.imageUrl) as string} alt="" className="h-12 w-12 rounded object-cover" /> : <span className="h-12 w-12 rounded bg-zinc-100" />}
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-secondary">{c.name}</p><p className="truncate text-xs text-zinc-500">{c.headline ?? statusLabel(c.type)}</p></div>
                  <Button variant="outline" size="sm" onClick={() => setSelected((s) => [...s, c.id])}>Add</Button>
                </li>))}</ul>
            )}
          </div>
        </TabsContent>

        <TabsContent value="budget" className="card max-w-3xl space-y-5 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input type="number" min={0} step="0.01" label="Daily budget (₹)" value={f.dailyBudget} onChange={(e) => set("dailyBudget", e.target.value)} />
            <Input type="number" min={0} step="0.01" label="Total budget (₹)" value={f.totalBudget} onChange={(e) => set("totalBudget", e.target.value)} />
          </div>
          {errors.budget && <p role="alert" className="text-xs text-error">{errors.budget}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input type="datetime-local" label="Starts at" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
            <Input type="datetime-local" label="Ends at" value={f.endsAt} error={errors.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input type="number" min={1} max={1000} label="Max impressions per user" value={f.maxImpressionsPerUser} error={errors.max} onChange={(e) => set("maxImpressionsPerUser", e.target.value)} />
            <Input type="number" min={1} max={365} label="Frequency window (days)" value={f.frequencyWindowDays} error={errors.window} hint="The cap is counted over this rolling window." onChange={(e) => set("frequencyWindowDays", e.target.value)} />
          </div>
          <p className="text-xs text-zinc-500">TODO: budgets are stored but not yet enforced — spend ingestion from ad platforms arrives with the platform integrations.</p>
        </TabsContent>

        <TabsContent value="settings" className="card max-w-3xl space-y-5 p-5">
          <Select label="Attribution model" value={f.attributionModel} onChange={(e) => set("attributionModel", e.target.value as AttributionModel)} hint="Last click credits the latest click in the window; with no click, a prior impression is credited as view-through.">
            {ATTRIBUTION_MODELS.map((m) => <option key={m} value={m}>{statusLabel(m)}</option>)}
            {!ATTRIBUTION_MODELS.includes(f.attributionModel) && <option value={f.attributionModel}>{statusLabel(f.attributionModel)} (not computed yet)</option>}
          </Select>
          <Input type="number" min={1} max={90} label="Attribution window (days)" value={f.attributionWindowDays} error={errors.attr} onChange={(e) => set("attributionWindowDays", e.target.value)} />
        </TabsContent>
      </Tabs>
    </>
  );
}
