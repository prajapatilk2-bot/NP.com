"use client";

import { Copy, Gift } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { inr } from "@/lib/api/checkout";
import { createTopup, getWallet, getWalletTransactions, TX_LABEL, verifyTopup, type WalletSummary } from "@/lib/api/wallet";
import { cn } from "@/lib/cn";
import { launchPayment, toSession } from "@/lib/payments/launch";

const dateOf = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const bonusFor = (w: WalletSummary, paise: number) => w.topup.bonusTiers.reduce((best, t) => {
  if (paise < t.minPaise) return best;
  const raw = t.type === "PERCENT" ? Math.floor((paise * t.percentBp) / 10000) : t.flatPaise;
  return Math.max(best, t.maxPaise != null ? Math.min(raw, t.maxPaise) : raw);
}, 0);

function AddMoney({ w, onDone }: { w: WalletSummary; onDone: () => void }) {
  const { user } = useAuth();
  const { addToast } = useToast();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const paise = Math.round(Number(amount) * 100);
  const valid = Number.isFinite(paise) && paise >= w.topup.minPaise && paise <= w.topup.maxPaise;
  const quick = [50000, 100000, 200000].filter((p) => p >= w.topup.minPaise && p <= w.topup.maxPaise);
  const bonus = valid ? bonusFor(w, paise) : 0;
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const c = await createTopup(paise);
      if (c.error) { setErr(c.error.status === 503 ? "Payments are being set up. Please try again later." : c.error.message); return; }
      const out = await launchPayment(toSession(c.data), { description: "Add money to NutroPact Cash", customer: { name: user ? `${user.firstName} ${user.lastName}`.trim() : undefined, email: user?.email, phone: user?.phone ?? undefined } });
      if (out.status !== "paid") { setErr(out.message); return; }
      const v = await verifyTopup({ topupId: c.data.topupId, gatewayOrderId: out.gatewayOrderId, gatewayPaymentId: out.paymentId, signature: out.signature });
      if (v.error) { setErr(v.error.message); return; }
      if (v.data.status === "PAID") { addToast(`${inr(v.data.amountPaise)}${v.data.bonusPaise ? ` + ${inr(v.data.bonusPaise)} bonus` : ""} added`, "success"); setAmount(""); onDone(); }
      else setErr("We're confirming your payment. Your balance will update shortly.");
    } finally { setBusy(false); }
  };
  return (
    <section className="card space-y-3 p-5" aria-label="Add money" data-testid="add-money">
      <h2 className="font-display text-lg font-bold">Add money</h2>
      <div className="flex flex-wrap gap-2">{quick.map((p) => <button key={p} type="button" onClick={() => setAmount(String(p / 100))} className={cn("rounded-full border px-4 py-1.5 text-sm font-semibold", Number(amount) * 100 === p ? "border-primary bg-primary/10 text-primary" : "border-zinc-300")}>{inr(p)}</button>)}</div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <label className="flex-1"><span className="mb-1 block text-sm font-medium text-zinc-700">Amount (₹)</span>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`${w.topup.minPaise / 100} – ${w.topup.maxPaise / 100}`} className="h-11 w-full rounded-xl border border-zinc-300 px-3 text-base focus:outline-none focus:ring-2 focus:ring-primary/30" />
          <span className="mt-1 block text-xs text-zinc-500">Between {inr(w.topup.minPaise)} and {inr(w.topup.maxPaise)}. Paid securely through our payment partner.</span></label>
        <Button size="lg" loading={busy} disabled={!valid || busy} onClick={go} className="sm:mt-6">{valid ? `Add ${inr(paise)}` : "Add money"}</Button>
      </div>
      {bonus > 0 && <p className="rounded-xl bg-success/10 p-3 text-sm font-semibold text-success" data-testid="topup-bonus">You&apos;ll get {inr(bonus)} extra as promo balance.</p>}
      {w.topup.bonusTiers.length > 0 && bonus === 0 && <p className="text-xs text-zinc-500">Add {inr(Math.min(...w.topup.bonusTiers.map((t) => t.minPaise)))} or more to get bonus balance.</p>}
      {err && <p role="alert" className="rounded-xl bg-error/10 p-3 text-sm text-error">{err}</p>}
    </section>
  );
}

function History() {
  const [f, setF] = useState({ bucket: "", direction: "" });
  const [page, setPage] = useState(1);
  const { data, isLoading } = useSWR(["wallet-tx", f.bucket, f.direction, page], async () => { const r = await getWalletTransactions({ bucket: f.bucket || undefined, direction: f.direction || undefined, page, limit: 10 }); if (r.error) throw new Error(r.error.message); return r.data; }, { keepPreviousData: true, revalidateOnFocus: false });
  const chip = (k: "bucket" | "direction", v: string, label: string) => <button key={label} type="button" aria-pressed={f[k] === v} onClick={() => { setF({ ...f, [k]: v }); setPage(1); }} className={cn("rounded-full border px-3 py-1 text-xs font-semibold", f[k] === v ? "border-primary bg-primary/10 text-primary" : "border-zinc-300 text-zinc-600")}>{label}</button>;
  return (
    <section aria-label="Wallet history" className="space-y-3">
      <h2 className="font-display text-lg font-bold">History</h2>
      <div className="flex flex-wrap gap-2">{chip("direction", "", "All")}{chip("direction", "CREDIT", "Money in")}{chip("direction", "DEBIT", "Money out")}<span className="mx-1 w-px bg-zinc-200" aria-hidden />{chip("bucket", "", "Cash + promo")}{chip("bucket", "CASH", "Cash")}{chip("bucket", "PROMO", "Promo")}</div>
      {isLoading && !data ? <Skeleton className="h-40 w-full rounded-2xl" /> : !data?.data.length ? <div className="card"><EmptyState icon={Gift} heading="No activity yet" subtext="Money you add, refunds and rewards will show up here." /></div> : (
        <ul className="card divide-y divide-zinc-100" data-testid="wallet-history">{data.data.map((t) => (
          <li key={t.id} className="flex items-start justify-between gap-3 p-4 text-sm">
            <span className="min-w-0"><span className="block font-semibold text-secondary">{TX_LABEL[t.type]} <span className={cn("ml-1 rounded px-1.5 text-[11px] font-semibold", t.bucket === "CASH" ? "bg-blue-100 text-blue-700" : "bg-amber-100 text-amber-700")}>{t.bucket === "CASH" ? "Cash" : "Promo"}</span></span>
              <span className="block truncate text-xs text-zinc-500">{t.note ?? ""}</span>
              <span className="block text-xs text-zinc-500">{dateOf(t.createdAt)}{t.expiresAt && t.remainingForExpiryPaise ? ` · ${inr(t.remainingForExpiryPaise)} expires ${dateOf(t.expiresAt)}` : ""}</span></span>
            <span className="shrink-0 text-right"><span className={cn("block font-bold", t.amountPaise > 0 ? "text-success" : "text-zinc-700")}>{t.amountPaise > 0 ? "+" : "−"}{inr(Math.abs(t.amountPaise))}</span><span className="block text-xs text-zinc-500">Balance {inr(t.balanceAfterPaise)}</span></span>
          </li>))}</ul>)}
      {data && data.meta.totalPages > 1 && <div className="flex items-center justify-between text-sm"><Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span className="text-zinc-500">Page {page} of {data.meta.totalPages}</span><Button variant="outline" size="sm" disabled={page >= data.meta.totalPages} onClick={() => setPage(page + 1)}>Next</Button></div>}
    </section>
  );
}

export function WalletView() {
  const { data: w, isLoading, mutate } = useSWR("wallet", async () => { const r = await getWallet(); if (r.error) throw new Error(r.error.message); return r.data; }, { revalidateOnFocus: false });
  const { addToast } = useToast();
  const [tick, setTick] = useState(0);
  const handled = useRef(false);
  // Redirect gateways send the customer back here with ?topup=success|failed (the API has already verified or failed it).
  useEffect(() => {
    if (handled.current) return; handled.current = true;
    const q = new URLSearchParams(window.location.search); const t = q.get("topup");
    if (!t) return;
    addToast(t === "success" ? "Payment received — your balance is updated." : "Your payment didn’t go through. If money was deducted it will be returned.", t === "success" ? "success" : "error");
    window.history.replaceState(null, "", window.location.pathname); void mutate();
  }, [addToast, mutate]);
  if (isLoading || !w) return <Skeleton className="h-72 w-full rounded-2xl" />;
  if (!w.enabled) return <EmptyState icon={Gift} heading={`${w.label} isn't available yet`} subtext="Check back soon." />;
  const refresh = () => { void mutate(); setTick((x) => x + 1); };
  const ref = w.referral;
  return (
    <div className="space-y-6" data-testid="wallet-page">
      <h1 className="font-display text-2xl font-extrabold text-secondary">{w.label}</h1>
      <section className="card grid gap-4 p-5 sm:grid-cols-3" aria-label="Balance">
        <div><p className="text-sm text-zinc-500">Total balance</p><p className="font-display text-3xl font-extrabold text-primary" data-testid="wallet-balance">{inr(w.balancePaise)}</p></div>
        <div><p className="text-sm text-zinc-500">Cash</p><p className="text-xl font-bold" data-testid="wallet-cash">{inr(w.cashPaise)}</p><p className="text-xs text-zinc-500">Refunds &amp; top-ups. Never expires.</p></div>
        <div><p className="text-sm text-zinc-500">Promo</p><p className="text-xl font-bold" data-testid="wallet-promo">{inr(w.promoPaise)}</p><p className="text-xs text-zinc-500">Cashback &amp; gifts. Up to {w.usage.promoMaxPercentBp / 100}% of an order.</p></div>
      </section>
      {w.status === "FROZEN" && <p role="alert" className="rounded-xl bg-error/10 p-3 text-sm text-error">Your {w.label} is on hold. Please contact support.</p>}
      {w.expiring.length > 0 && <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm" aria-label="Expiring balance" data-testid="expiring"><h2 className="mb-1 font-semibold text-amber-800">Use it before it expires</h2><ul>{w.expiring.map((e) => <li key={e.id}>{inr(e.paise)} expires on <strong>{dateOf(e.expiresAt)}</strong></li>)}</ul></section>}
      {w.topup.enabled && w.status === "ACTIVE" ? <AddMoney w={w} onDone={refresh} /> : <p className="text-sm text-zinc-500">Adding money isn&apos;t available right now.</p>}
      {ref?.code && (
        <section className="card space-y-2 p-5" aria-label="Refer a friend" data-testid="referral">
          <h2 className="font-display text-lg font-bold">Refer a friend</h2>
          <p className="text-sm text-zinc-600">Share your code. {ref.refereeRewardPaise > 0 ? `Your friend gets ${inr(ref.refereeRewardPaise)}` : "Your friend joins"}{ref.referrerRewardPaise > 0 ? ` and you get ${inr(ref.referrerRewardPaise)}` : ""} after their first order is delivered{ref.minOrderPaise > 0 ? ` (minimum order ${inr(ref.minOrderPaise)})` : ""}.</p>
          <div className="flex flex-wrap items-center gap-2"><code className="rounded-lg bg-zinc-100 px-3 py-2 font-mono text-base font-bold tracking-wider" data-testid="referral-code">{ref.code}</code>
            <Button variant="outline" size="sm" onClick={async () => { const link = `${window.location.origin}/account/register?ref=${ref.code}`; try { await navigator.clipboard.writeText(link); addToast("Invite link copied", "success"); } catch { addToast(link, "info"); } }}><Copy className="h-4 w-4" aria-hidden /> Copy invite link</Button></div>
          <p className="text-xs text-zinc-500">{ref.invited} joined · {inr(ref.earnedPaise)} earned</p>
        </section>)}
      <History key={tick} />
    </div>
  );
}
