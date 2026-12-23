"use client";

import { Banknote, Gift, Landmark, Plus, RotateCcw, ShieldCheck, TimerOff, Trash2, Wallet } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatCard } from "@/components/ui/StatCard";
import { Switch } from "@/components/ui/Switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { ADMIN_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { inr } from "@/lib/api/payments-delivery";
import { type BonusTier, getWalletDashboard, getWalletSettings, runWalletJob, saveWalletSettings, type WalletConfig, type WalletJobName } from "@/lib/api/wallet";
import { LedgerTable } from "./LedgerTable";

/** Rupee text box that edits integer paise. */
function Money({ label, paise, onChange, nullable, hint, error }: { label: string; paise: number | null; onChange: (p: number | null) => void; nullable?: boolean; hint?: string; error?: string }) {
  const show = (p: number | null) => (p == null ? "" : String(p / 100));
  const [text, setText] = useState(show(paise));
  useEffect(() => { if ((text.trim() === "" ? null : Math.round(Number(text) * 100)) !== paise) setText(show(paise)); }, [paise]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Input label={`${label} (₹)`} inputMode="decimal" value={text} hint={hint} error={error} placeholder={nullable ? "no limit" : "0"}
    onChange={(e) => { const v = e.target.value; setText(v); if (v.trim() === "") return onChange(nullable ? null : 0); const n = Number(v); if (Number.isFinite(n) && n >= 0) onChange(Math.round(n * 100)); }} />;
}
/** Percent text box that edits basis points (10% = 1000). */
function Percent({ label, bp, onChange, hint }: { label: string; bp: number; onChange: (bp: number) => void; hint?: string }) {
  const [text, setText] = useState(String(bp / 100));
  useEffect(() => { if (Math.round(Number(text) * 100) !== bp) setText(String(bp / 100)); }, [bp]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Input label={`${label} (%)`} inputMode="decimal" value={text} hint={hint} onChange={(e) => { setText(e.target.value); const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0 && n <= 100) onChange(Math.round(n * 100)); }} />;
}
const Days = ({ label, v, onChange, max = 3650 }: { label: string; v: number; onChange: (n: number) => void; max?: number }) => <Input label={label} type="number" min={0} max={max} value={v} onChange={(e) => onChange(Math.max(0, Math.min(max, Math.floor(Number(e.target.value) || 0))))} />;
const Section = ({ title, hint, children, right }: { title: string; hint?: string; children: React.ReactNode; right?: React.ReactNode }) => (
  <section className="card space-y-3 p-4"><div className="flex items-start justify-between gap-3"><div><h3 className="font-semibold text-secondary">{title}</h3>{hint && <p className="text-xs text-zinc-500">{hint}</p>}</div>{right}</div>{children}</section>
);

function SettingsTab() {
  const { data, mutate, isLoading } = useSWR("wallet-settings", () => unwrap(getWalletSettings()), { revalidateOnFocus: false });
  const [enabled, setEnabled] = useState(false); const [label, setLabel] = useState(""); const [cfg, setCfg] = useState<WalletConfig | null>(null); const [saving, setSaving] = useState(false);
  const { addToast } = useToast();
  useEffect(() => { if (data) { setEnabled(data.enabled); setLabel(data.label); setCfg(structuredClone(data.config)); } }, [data]);
  if (isLoading || !cfg) return <Skeleton className="h-96" />;
  const up = <K extends keyof WalletConfig>(k: K, p: Partial<WalletConfig[K]>) => setCfg({ ...cfg, [k]: { ...cfg[k], ...p } });
  const tiers = cfg.topup.bonusTiers;
  const setTier = (i: number, p: Partial<BonusTier>) => up("topup", { bonusTiers: tiers.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const errs: Record<string, string> = {};
  if (cfg.topup.minPaise > cfg.topup.maxPaise) errs.topupMax = "Must be at least the minimum";
  if (cfg.unpaidRelease.afterMinutes < 15) errs.release = "At least 15 minutes";
  const save = async () => {
    if (Object.keys(errs).length) return;
    setSaving(true);
    const r = await saveWalletSettings({ enabled, label: label.trim() || "NutroPact Cash", config: cfg });
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast("Wallet settings saved", "success"); await mutate();
  };
  return (
    <div className="space-y-4">
      <Section title="NutroPact Cash" hint="Master switch. While off, customers see no wallet anywhere and checkout is exactly as before." right={<Switch checked={enabled} onCheckedChange={setEnabled} label={enabled ? "On" : "Off"} />}>
        <Input label="Name shown to customers" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} className="max-w-sm" />
        <Select label="Who can see and use it" value={cfg.access.audience} onChange={(e) => up("access", { audience: e.target.value as "EVERYONE" | "STAFF" })} className="max-w-sm"
          hint={cfg.access.audience === "STAFF" ? "Only storefront accounts whose email matches an active team member (Admin → Team) see the wallet. Everyone else sees no change. Use this for live testing, then switch to Everyone." : "Every logged-in customer."}>
          <option value="EVERYONE">Everyone</option><option value="STAFF">Staff accounts only (live testing)</option></Select>
      </Section>

      <Section title="Adding money" hint="Customers top up through your active payment gateway (Admin → Integrations)." right={<Switch checked={cfg.topup.enabled} onCheckedChange={(v) => up("topup", { enabled: v })} label={cfg.topup.enabled ? "Allowed" : "Off"} />}>
        <div className="grid gap-3 sm:grid-cols-2"><Money label="Minimum top-up" paise={cfg.topup.minPaise} onChange={(p) => up("topup", { minPaise: p ?? 0 })} /><Money label="Maximum top-up" paise={cfg.topup.maxPaise} onChange={(p) => up("topup", { maxPaise: p ?? 0 })} error={errs.topupMax} /></div>
        <div>
          <p className="mb-1 text-sm font-medium text-zinc-700">Bonus tiers <span className="font-normal text-zinc-500">— the best matching tier is credited as promo balance</span></p>
          {tiers.length === 0 && <p className="text-sm text-zinc-500">No bonus.</p>}
          {tiers.map((t, i) => (
            <div key={i} className="mb-2 grid items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
              <Money label="When top-up ≥" paise={t.minPaise} onChange={(p) => setTier(i, { minPaise: p ?? 0 })} />
              <Select label="Bonus" value={t.type} onChange={(e) => setTier(i, { type: e.target.value as BonusTier["type"] })}><option value="FLAT">Flat ₹</option><option value="PERCENT">Percent</option></Select>
              {t.type === "FLAT" ? <Money label="Bonus" paise={t.flatPaise} onChange={(p) => setTier(i, { flatPaise: p ?? 0 })} /> : <Percent label="Bonus" bp={t.percentBp} onChange={(bp) => setTier(i, { percentBp: bp })} />}
              <Money label="Cap" paise={t.maxPaise} nullable onChange={(p) => setTier(i, { maxPaise: p })} />
              <Button variant="outline" size="sm" aria-label="Remove tier" onClick={() => up("topup", { bonusTiers: tiers.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" aria-hidden /></Button>
            </div>))}
          <Button variant="outline" size="sm" onClick={() => up("topup", { bonusTiers: [...tiers, { minPaise: 50000, type: "FLAT", flatPaise: 2500, percentBp: 0, maxPaise: null }] })}><Plus className="h-4 w-4" aria-hidden /> Add tier</Button>
        </div>
      </Section>

      <Section title="Paying with the wallet" hint="Promo balance is used first. Each balance can be limited to a share of the order.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Percent label="Cash balance: max share of an order" bp={cfg.usage.cashMaxPercentBp} onChange={(bp) => up("usage", { cashMaxPercentBp: bp })} hint="Refunds and top-ups. 100% = can pay the whole order." />
          <Percent label="Promo balance: max share of an order" bp={cfg.usage.promoMaxPercentBp} onChange={(bp) => up("usage", { promoMaxPercentBp: bp })} hint="Cashback, birthday and referral credits." />
        </div>
        <Switch checked={cfg.usage.allowWithCod} onCheckedChange={(v) => up("usage", { allowWithCod: v })} label="Allow wallet together with Cash on Delivery / Partial COD" />
        <Days label="Promo balance expires after (days)" v={cfg.promo.expiryDays} onChange={(n) => up("promo", { expiryDays: n })} />
      </Section>

      <Section title="Cashback" hint="Credited as promo balance once the order is delivered and the return window has passed. Only orders placed after you switch it on earn it." right={<Switch checked={cfg.cashback.enabled} onCheckedChange={(v) => up("cashback", { enabled: v })} label={cfg.cashback.enabled ? "On" : "Off"} />}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Percent label="Cashback" bp={cfg.cashback.percentBp} onChange={(bp) => up("cashback", { percentBp: bp })} />
          <Money label="Cap per order" paise={cfg.cashback.capPaise} nullable onChange={(p) => up("cashback", { capPaise: p })} />
          <Money label="Minimum order" paise={cfg.cashback.minOrderPaise} nullable onChange={(p) => up("cashback", { minOrderPaise: p })} />
          <Days label="Return window (days)" v={cfg.cashback.returnWindowDays} max={90} onChange={(n) => up("cashback", { returnWindowDays: n })} />
        </div>
        {cfg.cashback.startsAt && <p className="text-xs text-zinc-500">Counting orders placed since {new Date(cfg.cashback.startsAt).toLocaleString("en-IN")}.</p>}
      </Section>

      <Section title="Refunds" hint="Where money goes when an order is cancelled, returned or comes back (RTO). Money paid from the wallet always returns to the wallet.">
        <Select label="Default destination for online-paid refunds" value={cfg.refunds.defaultDestination} onChange={(e) => up("refunds", { defaultDestination: e.target.value as "ORIGINAL" | "WALLET" })} className="max-w-sm">
          <option value="ORIGINAL">Original payment source (gateway refund)</option><option value="WALLET">NutroPact Cash (instant)</option></Select>
      </Section>

      <Section title="Referral rewards" hint="Both sides earn promo balance after the new customer's first order is delivered and the return window has passed." right={<Switch checked={cfg.referral.enabled} onCheckedChange={(v) => up("referral", { enabled: v })} label={cfg.referral.enabled ? "On" : "Off"} />}>
        <div className="grid gap-3 sm:grid-cols-3"><Money label="Referrer earns" paise={cfg.referral.referrerRewardPaise} onChange={(p) => up("referral", { referrerRewardPaise: p ?? 0 })} /><Money label="New customer earns" paise={cfg.referral.refereeRewardPaise} onChange={(p) => up("referral", { refereeRewardPaise: p ?? 0 })} /><Money label="Minimum first order" paise={cfg.referral.minOrderPaise} onChange={(p) => up("referral", { minOrderPaise: p ?? 0 })} /></div>
      </Section>

      <Section title="Birthday credit" hint="Uses the existing Birthday automation schedule, but gives NutroPact Cash instead of the gift-bundle message." right={<Switch checked={cfg.birthday.enabled} onCheckedChange={(v) => up("birthday", { enabled: v })} label={cfg.birthday.enabled ? "On" : "Off"} />}>
        <div className="grid gap-3 sm:grid-cols-2"><Money label="Amount" paise={cfg.birthday.amountPaise} onChange={(p) => up("birthday", { amountPaise: p ?? 0 })} /><Days label="Expires after (days)" v={cfg.birthday.expiryDays} onChange={(n) => up("birthday", { expiryDays: n })} /></div>
        <p className="text-xs text-zinc-500">Customers' dates of birth are set at signup; customers can't change them later.</p>
      </Section>

      <Section title="Unpaid orders" hint="An online order that used wallet money but wasn't paid keeps that money locked. After this time it is cancelled (stock released) and the money returns to the wallet." right={<Switch checked={cfg.unpaidRelease.enabled} onCheckedChange={(v) => up("unpaidRelease", { enabled: v })} label={cfg.unpaidRelease.enabled ? "On" : "Off"} />}>
        <div className="max-w-xs"><Days label="Release after (minutes, 15–1440)" v={cfg.unpaidRelease.afterMinutes} max={1440} onChange={(n) => up("unpaidRelease", { afterMinutes: n })} /></div>
        {cfg.unpaidRelease.afterMinutes < 15 && <p role="alert" className="text-xs text-error">Minimum is 15 minutes, so a customer still paying isn&apos;t cancelled.</p>}
      </Section>
      <Section title="Manual adjustments" hint="Admins can credit or debit a customer's wallet from the customer page (a reason is always required). Super admins have no limit.">
        <div className="max-w-xs"><Money label="Per-change limit for the Admin role" paise={cfg.adminLimits.adminMaxPaise} onChange={(p) => up("adminLimits", { adminMaxPaise: p ?? 0 })} /></div>
      </Section>
      <div className="sticky bottom-0 -mx-1 flex justify-end border-t bg-white/90 p-3 backdrop-blur"><Button onClick={save} disabled={saving || Object.keys(errs).length > 0}>{saving ? "Saving…" : "Save wallet settings"}</Button></div>
    </div>
  );
}

function DashboardTab() {
  const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const { data, isLoading, mutate } = useSWR(["wallet-dash", from, to], () => unwrap(getWalletDashboard(from ? new Date(from).toISOString() : undefined, to ? new Date(`${to}T23:59:59`).toISOString() : undefined)), { revalidateOnFocus: false });
  const { addToast } = useToast();
  const run = async (job: WalletJobName) => { const r = await runWalletJob(job); if (r.error) addToast(r.error.message, "error"); else { addToast(`${job}: ${JSON.stringify(r.data)}`, "success"); void mutate(); } };
  if (isLoading || !data) return <Skeleton className="h-72" />;
  const { liability: l, period: p } = data;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Landmark} label="Total liability (owed to customers)" value={inr(l.totalPaise)} />
        <StatCard icon={Banknote} label="Cash balances" value={inr(l.cashPaise)} />
        <StatCard icon={Gift} label="Promo balances" value={inr(l.promoPaise)} />
        <StatCard icon={Wallet} label={`Wallets with balance (of ${l.wallets})`} value={l.funded} />
      </div>
      <div className="card flex flex-wrap items-end gap-3 p-3"><span className="text-sm font-semibold text-secondary">Activity</span><Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />{(from || to) && <Button variant="outline" size="sm" onClick={() => { setFrom(""); setTo(""); }}>All time</Button>}</div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Plus} label={`Top-ups (+${inr(p.topupBonusPaise)} bonus)`} value={inr(p.topupsPaise)} />
        <StatCard icon={Gift} label="Cashback given" value={inr(p.cashbackPaise)} />
        <StatCard icon={RotateCcw} label="Refunds to wallet" value={inr(p.refundsPaise)} />
        <StatCard icon={TimerOff} label="Expired" value={inr(p.expiredPaise)} />
        <StatCard icon={Wallet} label="Spent on orders" value={inr(p.spentOnOrdersPaise)} />
        <StatCard icon={Gift} label="Referral + birthday credits" value={inr(p.referralPaise + p.birthdayPaise)} />
        <StatCard icon={Landmark} label="Admin credits" value={inr(p.adminCreditsPaise)} />
        <StatCard icon={Landmark} label="Admin debits" value={inr(p.adminDebitsPaise)} />
      </div>
      <section className={`card flex flex-wrap items-center justify-between gap-3 p-4 text-sm ${data.reconcile.ok ? "" : "border-error"}`} data-testid="reconcile">
        <div className="flex items-center gap-2"><ShieldCheck className={`h-5 w-5 ${data.reconcile.ok ? "text-success" : "text-error"}`} aria-hidden />
          {data.reconcile.ok ? <span>Ledger reconciles: every one of {data.reconcile.wallets} wallets matches its transactions.</span> : <span className="text-error">{data.reconcile.problems.length} wallet(s) don&apos;t match their ledger: {data.reconcile.problems.slice(0, 3).map((x) => `${x.customerId} (${x.problem})`).join("; ")}</span>}</div>
        <RequireRole role={ADMIN_ROLES}><div className="flex flex-wrap gap-2">
          {(["cashback", "referral", "expiry", "expiry-reminders", "release-unpaid"] as const).map((j) => <Button key={j} size="sm" variant="outline" onClick={() => void run(j)}>Run {j.replace("-", " ")} now</Button>)}</div></RequireRole>
      </section>
      <section className="card p-4"><h3 className="mb-2 font-semibold text-secondary">Largest balances</h3>
        {data.topBalances.length === 0 ? <p className="text-sm text-zinc-500">No balances yet.</p> : <table className="w-full text-sm"><thead className="text-left text-zinc-500"><tr><th className="py-1">Customer</th><th>Cash</th><th>Promo</th><th>Status</th></tr></thead><tbody>
          {data.topBalances.map((b) => <tr key={b.customerId} className="border-t border-zinc-100"><td className="py-1.5"><Link className="text-primary hover:underline" href={`/customers/${b.customerId}`}>{b.name || b.email}</Link></td><td>{inr(b.cashPaise)}</td><td>{inr(b.promoPaise)}</td><td>{b.status === "FROZEN" ? "Frozen" : "Active"}</td></tr>)}</tbody></table>}
      </section>
    </div>
  );
}

export function WalletView() {
  return (
    <div className="space-y-4">
      <PageHeader title="NutroPact Cash" subtitle="Wallet liability, every transaction, and the rules for top-ups, cashback, referrals and refunds." />
      <Tabs defaultValue="dashboard">
        <TabsList><TabsTrigger value="dashboard">Dashboard</TabsTrigger><TabsTrigger value="ledger">Transactions</TabsTrigger><TabsTrigger value="settings">Settings</TabsTrigger></TabsList>
        <TabsContent value="dashboard"><DashboardTab /></TabsContent>
        <TabsContent value="ledger"><LedgerTable /></TabsContent>
        <TabsContent value="settings"><RequireRole role={ADMIN_ROLES} fallback={<p className="card p-6 text-sm text-zinc-500">Only admins can change wallet settings.</p>}><SettingsTab /></RequireRole></TabsContent>
      </Tabs>
    </div>
  );
}
