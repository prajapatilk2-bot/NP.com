"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input, Select } from "@/components/ui/FormField";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { getProviderStatus, testPaymentGateway, testSms, testWhatsAppProvider, type ProviderTestResult } from "@/lib/api/providers";
import { getSettings, updateSettings } from "@/lib/api/settings";
import { listWhatsAppTemplates } from "@/lib/api/whatsapp";
import { cn } from "@/lib/cn";
import { aisensyKey, PROVIDER_CATEGORIES, type ProviderCategory, type ProviderField } from "@/lib/providers";

/** Secrets come back from the API as "••••••••" + last 4 characters — never the real value. */
const isMasked = (v: string | undefined) => !!v && v.startsWith("••");

export function ProviderSections() {
  const settings = useSWR("settings", () => unwrap(getSettings()), { revalidateOnFocus: false });
  const status = useSWR("provider-status", () => unwrap(getProviderStatus()), { revalidateOnFocus: false });
  if (settings.isLoading) return <div className="mt-8 space-y-4"><Skeleton className="h-64 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (settings.error || !settings.data) return <p role="alert" className="mt-8 text-sm text-error">{(settings.error as Error | undefined)?.message ?? "Couldn’t load provider settings"}</p>;
  return (
    <div className="mt-10 space-y-6" aria-label="Payment, SMS and WhatsApp providers">
      {PROVIDER_CATEGORIES.map((c) => <ProviderSection key={c.id} category={c} saved={settings.data as Record<string, string>} configured={status.data?.[c.id]} onSaved={async (next) => { await settings.mutate(next, { revalidate: false }); await status.mutate(); }} />)}
    </div>
  );
}

function ProviderSection({ category, saved, configured, onSaved }: { category: ProviderCategory; saved: Record<string, string>; configured?: { active: string; providers: { id: string; configured: boolean }[] }; onSaved: (next: Record<string, string>) => Promise<void> }) {
  const { addToast } = useToast();
  const [form, setForm] = useState<Record<string, string>>(saved);
  const [selected, setSelected] = useState(saved[category.activeKey] || category.options[0]!.id);
  const [saving, setSaving] = useState(false), [testing, setTesting] = useState(false), [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<ProviderTestResult | null>(null);
  const [phone, setPhone] = useState("");
  const savedActive = saved[category.activeKey] || category.options[0]!.id;
  useEffect(() => { setForm(saved); setSelected(saved[category.activeKey] || category.options[0]!.id); }, [saved, category]);

  const option = category.options.find((o) => o.id === selected) ?? category.options[0]!;
  const templates = useSWR(category.id === "whatsapp" && selected === "aisensy" ? "wa-templates" : null, async () => unwrap(listWhatsAppTemplates()));
  const campaignFields: ProviderField[] = useMemo(() => (templates.data ?? []).map((t) => ({ key: aisensyKey(t.name), label: `Campaign for “${t.name}”`, hint: "Leave blank to use the template name" })), [templates.data]);
  const fields = [...option.fields, ...campaignFields];
  const isConfigured = (id: string) => configured?.providers.find((p) => p.id === id)?.configured;

  const changed = () => {
    const values: Record<string, string> = {};
    for (const f of fields) { const v = (form[f.key] ?? "").trim(); if (v !== (saved[f.key] ?? "")) values[f.key] = v; }
    if (selected !== savedActive) values[category.activeKey] = selected;
    return values;
  };

  const persist = async (): Promise<boolean> => {
    const values = changed();
    if (!Object.keys(values).length) return true;
    setSaving(true);
    const r = await updateSettings(values);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return false; }
    addToast(`${category.title} settings saved`, "success");
    await onSaved(r.data);
    return true;
  };
  // Switching the ACTIVE provider changes what customers experience immediately → confirm first.
  const requestSave = (thenTest: boolean) => { if (selected !== savedActive) { setConfirm(true); setPendingTest(thenTest); } else void run(thenTest); };
  const [pendingTest, setPendingTest] = useState(false);
  const run = async (thenTest: boolean) => {
    setResult(null);
    if (!(await persist())) return;
    if (thenTest) await test();
  };
  const test = async () => {
    setTesting(true);
    const r = category.id === "payment" ? await testPaymentGateway(selected) : category.id === "sms" ? await testSms(phone.trim() || undefined) : await testWhatsAppProvider();
    setTesting(false);
    setResult(r.error ? { ok: false, error: r.error.message } : r.data);
  };
  const outcome = result && (result.ok ?? result.success);

  return (
    <section className="card p-5" aria-labelledby={`prov-${category.id}`}>
      <h2 id={`prov-${category.id}`} className="font-display text-lg font-bold text-secondary">{category.title}</h2>
      <p className="mb-4 text-sm text-zinc-500">{category.blurb}</p>
      <fieldset className="mb-5">
        <legend className="mb-2 text-sm font-medium text-zinc-700">{category.legend}</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={category.legend}>
          {category.options.map((o) => (
            <label key={o.id} className={cn("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm", selected === o.id ? "border-primary bg-primary/5" : "border-zinc-300 hover:border-zinc-400")}>
              <input type="radio" name={`active-${category.id}`} value={o.id} checked={selected === o.id} onChange={() => { setSelected(o.id); setResult(null); }} className="accent-primary" />
              <span className="font-medium text-secondary">{o.label}</span>
              {o.badge && <span className="text-xs text-zinc-500">({o.badge})</span>}
              {o.id === savedActive && <span className="rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-green-700">Active</span>}
              {o.id !== "disabled" && isConfigured(o.id) === false && <span className="text-xs text-zinc-400">no credentials</span>}
            </label>
          ))}
        </div>
      </fieldset>

      {option.warning && <p role="note" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">⚠️ {option.warning}</p>}
      {option.note && <p role="note" className="mb-4 rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600">{option.note}</p>}
      {option.guide && <p className="mb-4 text-sm"><a href={option.guide.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">{option.guide.text}<ExternalLink className="h-3.5 w-3.5" aria-hidden /></a></p>}
      {selected !== savedActive && isConfigured(selected) === false && selected !== "disabled" && <p role="status" className="mb-4 text-sm text-amber-700">{category.id === "payment" ? "Checkout shows “Payment not configured” until credentials for this gateway are saved." : "Save the credentials below, otherwise this provider can’t send yet."}</p>}

      <form autoComplete="off" onSubmit={(e) => { e.preventDefault(); requestSave(false); }}>
        {category.id === "whatsapp" && selected === "aisensy" && templates.isLoading && <Skeleton className="mb-3 h-10 w-full" />}
        <div className="grid gap-4 md:grid-cols-2">
          {fields.map((f) => f.options ? (
            <Select key={f.key} label={f.label} value={form[f.key] || f.options[0]!.value} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>
          ) : (
            <Input key={f.key} label={f.label} hint={f.hint ?? (f.secret ? "Encrypted at rest. Leave as is to keep the saved value." : undefined)} type={f.secret && !isMasked(form[f.key]) ? "password" : "text"} autoComplete="off" value={form[f.key] ?? ""}
              placeholder={f.secret && isMasked(saved[f.key]) ? "Enter new value to update" : undefined}
              onFocus={f.secret ? () => { if (isMasked(form[f.key])) setForm({ ...form, [f.key]: "" }); } : undefined}
              onBlur={f.secret ? () => { if (form[f.key] === "" && isMasked(saved[f.key])) setForm({ ...form, [f.key]: saved[f.key] as string }); } : undefined}
              onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
          ))}
        </div>
        {category.id === "sms" && selected !== "disabled" && <div className="mt-4 max-w-xs"><Input label="Test phone (optional)" type="tel" value={phone} placeholder="Defaults to the admin alert phone" onChange={(e) => setPhone(e.target.value)} /></div>}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button type="submit" loading={saving} disabled={testing}>{category.saveLabel}</Button>
          {selected !== "disabled" && <Button type="button" variant="outline" loading={testing} disabled={saving} onClick={() => requestSave(true)}>{category.testLabel}</Button>}
        </div>
      </form>
      {result && <p role="status" className={cn("mt-4 rounded-lg p-3 text-sm", outcome ? "bg-success/10 text-green-800" : "bg-error/10 text-error")}>{outcome ? "✓ " : "✕ "}{result.message ?? result.error ?? result.skipped ?? (outcome ? "OK" : "Failed")}{result.note ? ` — ${result.note}` : ""}</p>}

      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={`Switch active ${category.title.toLowerCase()} provider?`}
        description={<>Customers and notifications will use <strong>{option.label}</strong> immediately. Make sure its credentials are saved and tested.</>} confirmLabel={`Switch to ${option.label}`} onConfirm={() => run(pendingTest)} />
    </section>
  );
}
