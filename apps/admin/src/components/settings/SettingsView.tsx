"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { ImageUpload } from "@/components/ui/ImageUpload";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { ADMIN_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { getSettings, updateSettings } from "@/lib/api/settings";
import { cn } from "@/lib/cn";
import type { SettingsMap } from "@/types/api";
import { TABS, type FieldDef, type TabDef } from "./settingsConfig";

// Loaded only when the tab is opened (it carries the whole form-builder).
const RegistrationFormTab = dynamic(() => import("./RegistrationFormTab").then((m) => m.RegistrationFormTab), { loading: () => <Skeleton className="h-64" /> });

/** Secrets come back from the API as "••••••••" + last 4 characters — never the real value. */
const isMasked = (v: string | undefined) => !!v && v.startsWith("••");

function FieldControl({ f, form, data, set }: { f: FieldDef; form: SettingsMap; data: SettingsMap; set: (key: string, v: string) => void }) {
  const raw = form[f.key] ?? "";
  switch (f.kind) {
    case "image":
      return <ImageUpload folder="branding" label={f.label} value={raw} onChange={(v) => set(f.key, v)} maxBytes={f.maxBytes} hint={f.imageHint} allowIco={f.allowIco} />;
    case "bool": {
      const on = (raw === "" ? f.defaultValue : raw) === "true";
      return <div><Switch label={f.label} checked={on} onCheckedChange={(v) => set(f.key, v ? "true" : "false")} />{f.hint && <p className="mt-1 text-xs text-zinc-500">{f.hint}</p>}</div>;
    }
    case "select":
      return <Select label={f.label} hint={f.hint} value={raw} onChange={(e) => set(f.key, e.target.value)}><option value="">{f.defaultValue ? `Default (${f.options?.find((o) => o.value === f.defaultValue)?.label ?? f.defaultValue})` : "Not set"}</option>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>;
    case "textarea": case "html":
      return <Textarea label={f.label} hint={f.hint} rows={f.rows ?? 3} value={raw} placeholder={f.placeholder} className={f.kind === "html" ? "font-mono text-xs" : undefined} onChange={(e) => set(f.key, e.target.value)} />;
    case "color":
      return (
        <div>
          <span className="mb-1 block text-sm font-medium text-zinc-700">{f.label}</span>
          <div className="flex items-center gap-2">
            <input type="color" aria-label={`${f.label} picker`} value={/^#[0-9a-fA-F]{6}$/.test(raw) ? raw : f.defaultValue ?? "#000000"} onChange={(e) => set(f.key, e.target.value.toUpperCase())} className="h-10 w-12 cursor-pointer rounded border border-zinc-300 bg-white p-1" />
            <Input aria-label={f.label} placeholder={f.defaultValue ?? "#RRGGBB"} value={raw} onChange={(e) => set(f.key, e.target.value)} />
          </div>
        </div>
      );
    case "secret":
      return (
        <Input label={f.label} hint={data[f.key] ? "A value is saved. Type a new one to replace it; it is never shown." : "Not set. Write-only field."}
          type={!isMasked(raw) ? "password" : "text"} autoComplete="new-password" value={raw} placeholder={isMasked(data[f.key]) ? "Enter new value to update" : undefined}
          onFocus={() => { if (isMasked(raw)) set(f.key, ""); }} onBlur={() => { if (raw === "" && isMasked(data[f.key])) set(f.key, data[f.key] as string); }} onChange={(e) => set(f.key, e.target.value)} />
      );
    default:
      return <Input label={f.label} hint={f.hint} type={f.kind === "time" ? "text" : f.kind ?? "text"} inputMode={f.kind === "number" ? "decimal" : undefined} min={f.kind === "number" ? 0 : undefined} autoComplete="off" placeholder={f.placeholder ?? f.defaultValue ?? (f.kind === "time" ? "HH:MM" : undefined)} value={raw} onChange={(e) => set(f.key, e.target.value)} />;
  }
}

function SettingsForm() {
  const { addToast } = useToast();
  const { data, error, isLoading, mutate } = useSWR("settings", () => unwrap(getSettings()), { revalidateOnFocus: false });
  const [form, setForm] = useState<SettingsMap>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [active, setActive] = useState<string>(TABS[0]!.id);
  useEffect(() => { if (data) setForm(data); }, [data]);
  // Deep link: /settings#tax
  useEffect(() => { const h = window.location.hash.slice(1); if (TABS.some((t) => t.id === h)) setActive(h); }, []);
  const choose = (id: string) => { setActive(id); history.replaceState(null, "", `#${id}`); };
  const tab = useMemo(() => TABS.find((t) => t.id === active) ?? TABS[0]!, [active]);

  if (isLoading) return <Skeleton className="h-64" />;
  if (error || !data) return <p role="alert" className="text-error">{(error as Error | undefined)?.message ?? "Couldn't load settings"}</p>;

  const dirtyIn = (t: TabDef) => (t.fields ?? []).some((f) => (form[f.key] ?? "") !== (data[f.key] ?? ""));

  // Each tab saves only its own keys. Secrets are write-only: the field shows a mask and is only sent once edited.
  const save = async (t: TabDef) => {
    setSaving(t.id);
    const values: SettingsMap = {};
    for (const f of t.fields ?? []) if ((form[f.key] ?? "") !== (data[f.key] ?? "")) values[f.key] = form[f.key] ?? "";
    if (Object.keys(values).length === 0) { setSaving(null); addToast("Nothing to save", "info"); return; }
    const r = await updateSettings(values);
    setSaving(null);
    if (r.error) addToast(r.error.message, "error"); else { addToast("Settings saved", "success"); await mutate(r.data, { revalidate: false }); setForm(r.data); }
  };

  return (
    <div className="grid gap-6 md:grid-cols-[13rem_1fr]">
      {/* mobile: dropdown */}
      <div className="md:hidden"><Select aria-label="Settings section" value={active} onChange={(e) => choose(e.target.value)}>{TABS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</Select></div>
      {/* desktop: left nav */}
      <nav aria-label="Settings sections" className="hidden md:block">
        <ul className="sticky top-4 space-y-0.5">
          {TABS.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => choose(t.id)} aria-current={t.id === active ? "page" : undefined}
                className={cn("flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-semibold transition-colors", t.id === active ? "bg-primary/10 text-primary" : "text-zinc-600 hover:bg-zinc-100 hover:text-secondary")}>
                {t.label}{dirtyIn(t) && <span className="h-2 w-2 rounded-full bg-warning" title="Unsaved changes" />}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <section aria-label={tab.label} className="min-w-0">
        <h2 className="font-display text-lg font-bold text-secondary">{tab.label}</h2>
        {tab.description && <p className="mb-4 text-sm text-zinc-500">{tab.description}</p>}
        {tab.custom === "signup" ? (
          <RegistrationFormTab settings={data} onSaved={(next) => { void mutate(next, { revalidate: false }); setForm((f) => ({ ...f, ...next })); }} />
        ) : (
          <form className="card max-w-2xl space-y-4 p-5" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(tab); }}>
            {tab.fields!.map((f) => <FieldControl key={f.key} f={f} form={form} data={data} set={(key, v) => setForm((cur) => ({ ...cur, [key]: v }))} />)}
            {tab.note && <p className="text-xs text-zinc-500">{tab.note}</p>}
            {tab.id === "payment" && <p className="text-xs text-zinc-500">TODO: the payment service still reads Razorpay credentials from server environment variables; values saved here are stored but not yet used by it.</p>}
            <Button type="submit" loading={saving === tab.id}>Save {tab.label.toLowerCase()} settings</Button>
          </form>
        )}
      </section>
    </div>
  );
}

export function SettingsView() {
  return (
    <>
      <PageHeader title="Settings" subtitle="Store, branding, checkout, shipping, payment and customer-facing configuration" />
      <RequireRole role={ADMIN_ROLES} fallback={<p className="text-zinc-500">You don&apos;t have access to Settings.</p>}><SettingsForm /></RequireRole>
    </>
  );
}
