"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { listCategories } from "@/lib/api/categories";
import { listProducts } from "@/lib/api/products";
import { createSegment, getSegment, previewSegment, rulesProblem, updateSegment, type Group, type Preview } from "@/lib/api/segments";
import type { Category } from "@/types/api";
import { RuleBuilder, type Option } from "./RuleBuilder";

const flatten = (cs: Category[]): Option[] => cs.flatMap((c) => [{ id: c.id, name: c.name }, ...flatten(c.children ?? [])]);
const EMPTY: Group = { operator: "AND", conditions: [] };

export function SegmentForm({ id }: { id?: string }) {
  const router = useRouter();
  const { addToast } = useToast();
  const existing = useSWR(id ? ["segment", id] : null, () => unwrap(getSegment(id as string)), { revalidateOnFocus: false });
  const products = useSWR("seg-products", () => unwrap(listProducts({ limit: 100 })), { revalidateOnFocus: false });
  const categories = useSWR("seg-categories", () => unwrap(listCategories()), { revalidateOnFocus: false });

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [rules, setRules] = useState<Group>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<{ state: "idle" | "loading" | "done" | "error"; data?: Preview; error?: string }>({ state: "idle" });

  useEffect(() => {
    const s = existing.data;
    if (s) { setName(s.name); setDescription(s.description ?? ""); setIsActive(s.isActive); setRules(s.rules); }
  }, [existing.data]);

  const lookups = useMemo(() => ({ products: (products.data?.data ?? []).map((p) => ({ id: p.id, name: p.name })), categories: flatten(categories.data ?? []) }), [products.data, categories.data]);
  const problem = rulesProblem(rules);
  const rulesKey = JSON.stringify(rules);

  // Debounced live preview: a sampled estimate, nothing is saved.
  useEffect(() => {
    if (problem) { setPreview({ state: "idle" }); return; }
    setPreview({ state: "loading" });
    let cancelled = false;
    const t = setTimeout(async () => {
      const r = await previewSegment(rules);
      if (cancelled) return;
      setPreview(r.error ? { state: "error", error: r.error.message } : { state: "done", data: r.data });
    }, 700);
    return () => { cancelled = true; clearTimeout(t); };
  }, [rulesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const nameError = name.trim() ? undefined : "Name is required";
  const canSave = !nameError && !problem && !saving;
  const save = async () => {
    setSaving(true);
    const body = { name: name.trim(), description: description.trim() || undefined, rules, isActive };
    const r = id ? await updateSegment(id, body) : await createSegment(body);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast(id ? "Segment updated" : "Segment created", "success");
    router.push(`/segments/${r.data.id}`);
  };

  if (id && existing.isLoading) return <Skeleton className="h-96" />;
  if (id && existing.error) return <p role="alert" className="text-error">{(existing.error as Error).message}</p>;

  return (
    <>
      <PageHeader title={id ? "Edit segment" : "New segment"} subtitle="Choose who belongs to this audience" />
      <div className="space-y-5">
        <section className="card grid gap-4 p-4 md:grid-cols-2">
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} error={name !== "" || saving ? nameError : undefined} />
          <div className="flex items-end"><Switch checked={isActive} onCheckedChange={setIsActive} label="Active" /></div>
          <Textarea label="Description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} className="md:col-span-2" />
        </section>
        <section className="card p-4">
          <h2 className="mb-3 font-display font-bold text-secondary">Rules</h2>
          {(products.error || categories.error) && <p role="alert" className="mb-2 text-sm text-error">Could not load products/categories for the pickers.</p>}
          <RuleBuilder value={rules} onChange={setRules} lookups={lookups} />
          {problem && <p role="alert" className="mt-2 text-sm text-amber-700">{problem}</p>}
          <p className="mt-3 text-sm text-zinc-600" role="status" aria-live="polite">
            {preview.state === "loading" ? "Estimated members: calculating…" : preview.state === "done" && preview.data ? <>Estimated members: <strong className="text-secondary">{preview.data.estimated}</strong> of {preview.data.totalCustomers} customers{preview.data.exact ? "" : ` (estimate from a sample of ${preview.data.sampled})`}</> : preview.state === "error" ? <span className="text-error">Preview failed: {preview.error}</span> : "Estimated members: add a complete condition to see an estimate."}
          </p>
        </section>
        <div className="flex justify-end gap-3"><Button variant="outline" onClick={() => router.push(id ? `/segments/${id}` : "/segments")} disabled={saving}>Cancel</Button><Button onClick={save} loading={saving} disabled={!canSave}>{id ? "Save changes" : "Create segment"}</Button></div>
      </div>
    </>
  );
}
