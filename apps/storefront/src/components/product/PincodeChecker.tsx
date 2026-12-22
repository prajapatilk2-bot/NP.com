"use client";

import { MapPin, Truck, Banknote } from "lucide-react";
import { useEffect, useState } from "react";
import { checkPincode, inr, type PincodeCheck } from "@/lib/api/checkout";

const KEY = "np_pincode";

/** Product page: delivery ETA, delivery charge and COD availability for a pincode, from the same rules checkout uses. */
export function PincodeChecker({ productId, amountPaise }: { productId: string; amountPaise: number }) {
  const [pin, setPin] = useState("");
  const [res, setRes] = useState<PincodeCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (p: string) => {
    if (!/^\d{6}$/.test(p)) { setErr("Enter a 6-digit pincode"); setRes(null); return; }
    setBusy(true); setErr(null);
    const r = await checkPincode(p, amountPaise, productId);
    setBusy(false);
    if (r.error) { setErr(r.error.message); setRes(null); return; }
    setRes(r.data);
    try { localStorage.setItem(KEY, p); } catch { /* private mode */ }
  };
  // Remember the last pincode so returning shoppers see their delivery info straight away.
  useEffect(() => { try { const p = localStorage.getItem(KEY); if (p && /^\d{6}$/.test(p)) { setPin(p); void run(p); } } catch { /* ignore */ } }, [productId, amountPaise]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="rounded-2xl border border-zinc-200 p-4" data-testid="pincode-checker">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(pin); }}>
        <label htmlFor="pdp-pincode" className="sr-only">Delivery pincode</label>
        <div className="relative flex-1">
          <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden />
          <input id="pdp-pincode" inputMode="numeric" autoComplete="postal-code" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            placeholder="Enter pincode" className="h-11 w-full rounded-xl border border-zinc-300 pl-9 pr-3 text-base focus:border-primary focus:outline-none" />
        </div>
        <button type="submit" disabled={busy} className="h-11 rounded-xl bg-secondary px-4 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Checking…" : "Check"}</button>
      </form>
      {err && <p role="alert" className="mt-2 text-sm text-error">{err}</p>}
      {res && (
        <ul className="mt-3 space-y-2 text-sm" aria-live="polite">
          <li className="flex gap-2"><Truck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span><strong>{res.etaText}</strong> · {res.standard.chargePaise === 0 ? <span className="text-success">Free delivery</span> : <>Delivery {inr(res.standard.chargePaise)}{res.standard.freeAbovePaise ? ` (free above ${inr(res.standard.freeAbovePaise)})` : ""}</>}
              {res.express?.chargePaise != null && <span className="block text-zinc-600">Express available · {inr(res.express.chargePaise)}</span>}</span></li>
          <li className="flex gap-2"><Banknote className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span data-testid="pincode-cod">{res.cod.available ? <>Cash on delivery available{res.cod.feePaise ? ` · ${inr(res.cod.feePaise)} handling fee` : ""}</> : <span className="text-zinc-600">Cash on delivery not available{res.cod.reason ? ` — ${res.cod.reason}` : ""}</span>}</span></li>
        </ul>
      )}
    </div>
  );
}
