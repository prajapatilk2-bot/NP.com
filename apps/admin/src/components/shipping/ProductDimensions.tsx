"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/FormField";
import { useToast } from "@/context/ToastContext";
import { setProductDimensions } from "@/lib/api/shipping";

/** Shipping dimensions used by packaging bin-packing. Products without them are flagged for manual packaging. */
export function ProductDimensions({ productId, initial }: { productId: string; initial: { lengthCm?: number | null; widthCm?: number | null; heightCm?: number | null; weightGrams?: number | null } }) {
  const { addToast } = useToast();
  const [v, setV] = useState({ lengthCm: String(initial.lengthCm ?? ""), widthCm: String(initial.widthCm ?? ""), heightCm: String(initial.heightCm ?? ""), weightGrams: String(initial.weightGrams ?? "") });
  const [busy, setBusy] = useState(false);
  const valid = [v.lengthCm, v.widthCm, v.heightCm, v.weightGrams].every((x) => Number(x) > 0);
  const save = async () => {
    setBusy(true);
    const r = await setProductDimensions(productId, { lengthCm: Number(v.lengthCm), widthCm: Number(v.widthCm), heightCm: Number(v.heightCm), weightGrams: Number(v.weightGrams) });
    setBusy(false);
    addToast(r.error ? r.error.message : "Shipping dimensions saved", r.error ? "error" : "success");
  };
  const f = (k: keyof typeof v, label: string) => <Input label={label} type="number" min={0} step="any" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />;
  return (
    <section className="card space-y-3 p-5">
      <div><h3 className="font-display font-bold">Shipping dimensions</h3><p className="text-sm text-zinc-500">One packed unit. Needed so orders can be boxed automatically.</p></div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{f("lengthCm", "Length (cm)")}{f("widthCm", "Width (cm)")}{f("heightCm", "Height (cm)")}{f("weightGrams", "Weight (g)")}</div>
      <Button type="button" loading={busy} disabled={busy || !valid} onClick={save}>Save dimensions</Button>
    </section>
  );
}
