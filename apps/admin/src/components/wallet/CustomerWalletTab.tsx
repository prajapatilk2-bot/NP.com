"use client";

import { Lock, Unlock } from "lucide-react";
import { useRef, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { ADMIN_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { inr } from "@/lib/api/payments-delivery";
import { adjustWallet, freezeWallet, getCustomerWallet, unfreezeWallet, type WalletBucket } from "@/lib/api/wallet";
import { formatDateTime } from "@/lib/format";
import { LedgerTable } from "./LedgerTable";

function AdjustModal({ id, limit, onClose, onDone }: { id: string; limit: number; onClose: () => void; onDone: () => void }) {
  const { addToast } = useToast();
  const [direction, setDirection] = useState<"CREDIT" | "DEBIT">("CREDIT"); const [bucket, setBucket] = useState<WalletBucket>("CASH");
  const [amount, setAmount] = useState(""); const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false);
  const requestId = useRef(crypto.randomUUID());   // a double click re-sends the same id, so it is applied once
  const paise = Math.round(Number(amount) * 100);
  const valid = Number.isFinite(paise) && paise >= 100 && reason.trim().length >= 3;
  const submit = async () => {
    setBusy(true);
    const r = await adjustWallet(id, { direction, bucket, amountPaise: paise, reason: reason.trim(), requestId: requestId.current });
    setBusy(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast(direction === "CREDIT" ? "Wallet credited" : "Wallet debited", "success"); onDone();
  };
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Adjust wallet" description={`Recorded in the ledger and the audit log. Your limit per change: ${inr(limit)} (super admins: none).`}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Action" value={direction} onChange={(e) => setDirection(e.target.value as "CREDIT" | "DEBIT")}><option value="CREDIT">Add money</option><option value="DEBIT">Take money</option></Select>
          <Select label="Balance" value={bucket} onChange={(e) => setBucket(e.target.value as WalletBucket)}><option value="CASH">Cash (no expiry)</option><option value="PROMO">Promo (expires)</option></Select>
        </div>
        <Input label="Amount (₹)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={amount && !(paise >= 100) ? "At least ₹1" : undefined} />
        <Textarea label="Reason (required)" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} hint="The customer's support team and auditors see this." />
        <div className="flex justify-end gap-3 pt-1"><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!valid || busy} onClick={submit}>{busy ? "Saving…" : direction === "CREDIT" ? "Add money" : "Take money"}</Button></div>
      </div>
    </Modal>
  );
}

/** Customer detail → Wallet tab: balances, manual credit/debit, freeze, top-ups, ledger and audit trail. */
export function CustomerWalletTab({ id }: { id: string }) {
  const { data, error, isLoading, mutate } = useSWR(["customer-wallet", id], () => unwrap(getCustomerWallet(id)), { revalidateOnFocus: false });
  const { addToast } = useToast();
  const [adjust, setAdjust] = useState(false); const [freeze, setFreeze] = useState(false); const [reason, setReason] = useState(""); const [tick, setTick] = useState(0);
  if (isLoading) return <Skeleton className="h-64" />;
  if (error || !data) return <p role="alert" className="text-error">{(error as Error | undefined)?.message ?? "Could not load the wallet"}</p>;
  const w = data.wallet;
  const refresh = async () => { setTick((t) => t + 1); await mutate(); };
  return (
    <div className="space-y-4" data-testid="customer-wallet">
      <section className="card grid gap-4 p-4 sm:grid-cols-4">
        <div><p className="text-sm text-zinc-500">Total balance</p><p className="font-display text-2xl font-extrabold text-secondary" data-testid="wallet-total">{inr(w?.balancePaise ?? 0)}</p></div>
        <div><p className="text-sm text-zinc-500">Cash (refunds, top-ups)</p><p className="text-lg font-bold">{inr(w?.cashPaise ?? 0)}</p></div>
        <div><p className="text-sm text-zinc-500">Promo (cashback, gifts)</p><p className="text-lg font-bold">{inr(w?.promoPaise ?? 0)}</p></div>
        <div><p className="text-sm text-zinc-500">Status</p><StatusBadge status={w?.status === "FROZEN" ? "CANCELLED" : "ACTIVE"} label={w?.status === "FROZEN" ? "Frozen" : "Active"} />{w?.frozenReason && <p className="mt-1 text-xs text-zinc-500">{w.frozenReason}</p>}
          {!data.reconciled && <p className="mt-1 text-xs font-semibold text-error">Balance doesn&apos;t match the ledger!</p>}</div>
      </section>
      <RequireRole role={ADMIN_ROLES}>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAdjust(true)}>Add / take money</Button>
          {w?.status === "FROZEN" ? <Button variant="outline" onClick={async () => { const r = await unfreezeWallet(id); if (r.error) addToast(r.error.message, "error"); else { addToast("Wallet unfrozen", "success"); await refresh(); } }}><Unlock className="h-4 w-4" aria-hidden /> Unfreeze</Button>
            : <Button variant="outline" onClick={() => { setReason(""); setFreeze(true); }}><Lock className="h-4 w-4" aria-hidden /> Freeze</Button>}
        </div>
      </RequireRole>
      {!data.enabled && <p className="text-sm text-zinc-500">NutroPact Cash is switched off in Admin → NutroPact Cash. Existing balances are kept but customers can&apos;t use or add money.</p>}
      <h3 className="font-semibold text-secondary">Ledger</h3>
      <LedgerTable customerId={id} refreshKey={tick} />
      {data.topups.length > 0 && <section className="card p-4 text-sm"><h3 className="mb-2 font-semibold text-secondary">Top-ups</h3><ul className="divide-y divide-zinc-100">{data.topups.map((t) => <li key={t.id} className="flex justify-between py-1.5"><span>{inr(t.amountPaise)}{t.bonusPaise ? ` + ${inr(t.bonusPaise)} bonus` : ""}</span><span className="text-zinc-500"><StatusBadge status={t.status} /> {formatDateTime(t.createdAt)}</span></li>)}</ul></section>}
      <section className="card p-4 text-sm"><h3 className="mb-2 font-semibold text-secondary">Audit log</h3>
        {data.audit.length === 0 ? <p className="text-zinc-500">No manual changes.</p> : <ul className="divide-y divide-zinc-100">{data.audit.map((a) => <li key={a.id} className="py-1.5"><span className="font-medium">{a.action.replace("WALLET_", "").toLowerCase()}</span>{typeof a.after?.amountPaise === "number" && <> {inr(a.after.amountPaise as number)}</>} — {String(a.after?.reason ?? "—")} <span className="text-zinc-500">· {a.adminUser?.email ?? "system"} · {formatDateTime(a.createdAt)}</span></li>)}</ul>}</section>
      {adjust && <AdjustModal id={id} limit={data.adminMaxPaise} onClose={() => setAdjust(false)} onDone={() => { setAdjust(false); void refresh(); }} />}
      <Modal open={freeze} onOpenChange={setFreeze} title="Freeze wallet" description="The customer can't spend or add money while frozen. Refunds can still be credited.">
        <div className="space-y-3"><Textarea label="Reason (required)" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex justify-end gap-3"><Button variant="outline" onClick={() => setFreeze(false)}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 3} onClick={async () => { const r = await freezeWallet(id, reason.trim()); if (r.error) { addToast(r.error.message, "error"); return; } addToast("Wallet frozen", "success"); setFreeze(false); await refresh(); }}>Freeze</Button></div></div>
      </Modal>
    </div>
  );
}
