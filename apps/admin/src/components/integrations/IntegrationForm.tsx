"use client";

import Link from "next/link";
import { notFound } from "next/navigation";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { platformDef, testIntegration, type TestResult } from "@/lib/api/integrations";
import { getSettings, updateSettings } from "@/lib/api/settings";
import { TestResultView } from "./TestResultView";

/** Secrets come back from the API as "••••••••" + last 4 characters — never the real value. */
const isMasked = (v: string | undefined) => !!v && v.startsWith("••");

export function IntegrationForm({ platform }: { platform: string }) {
  const def = platformDef(platform);
  if (!def) notFound();
  const { addToast } = useToast();
  const settings = useSWR("settings", () => unwrap(getSettings()), { revalidateOnFocus: false });
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  useEffect(() => { if (settings.data) setForm(settings.data); }, [settings.data]);

  const fields = def.sections.flatMap((s) => s.fields);
  // Secrets are write-only: the API returns a mask, the field is only sent once the admin types a new value.
  const save = async () => {
    const data = settings.data;
    if (!data) return;
    const values: Record<string, string> = {};
    for (const f of fields) if ((form[f.key] ?? "") !== (data[f.key] ?? "")) values[f.key] = (form[f.key] ?? "").trim();
    if (!Object.keys(values).length) { addToast("Nothing to save", "info"); return; }
    setSaving(true);
    const r = await updateSettings(values);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast(`${def.name} settings saved`, "success");
    await settings.mutate(r.data, { revalidate: false });
    setForm(r.data);
  };
  const test = async () => {
    setTesting(true); setResult(null);
    const r = await testIntegration(def.id);
    setTesting(false);
    setResult(r.error ? { success: false, error: r.error.message } : r.data);
  };

  return (
    <RequireRole role={["ADMIN"]} fallback={<p className="text-zinc-500">You don’t have access to Integrations.</p>}>
      <PageHeader title={`${def.name} integration`} subtitle={def.blurb} actions={<Button asChild variant="outline"><Link href="/integrations">Back</Link></Button>} />
      {settings.isLoading ? <Skeleton className="h-72 max-w-xl" /> : settings.error || !settings.data ? <p role="alert" className="text-error">{(settings.error as Error | undefined)?.message ?? "Couldn't load settings"}</p> : ((data) => (
        <div className="max-w-xl space-y-5">
          <form className="card space-y-6 p-5" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {def.sections.map((s) => (
              <fieldset key={s.title} className="space-y-4">
                <legend className="mb-1 font-display text-sm font-bold uppercase tracking-wide text-zinc-500">{s.title}</legend>
                {s.fields.map((f) => (
                  <Input key={f.key} label={f.label} hint={f.hint ?? (f.secret ? "Write-only. Leave as is to keep the saved value." : undefined)} type={f.secret && !isMasked(form[f.key]) ? "password" : "text"} autoComplete="off"
                    value={form[f.key] ?? ""} placeholder={f.secret && isMasked(data[f.key]) ? "Enter new value to update" : undefined}
                    onFocus={f.secret ? () => { if (isMasked(form[f.key])) setForm({ ...form, [f.key]: "" }); } : undefined}
                    onBlur={f.secret ? () => { if (form[f.key] === "" && isMasked(data[f.key])) setForm({ ...form, [f.key]: data[f.key] as string }); } : undefined}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                ))}
              </fieldset>
            ))}
            <div className="flex flex-wrap gap-2"><Button type="submit" loading={saving}>Save</Button><Button type="button" variant="outline" loading={testing} disabled={saving} onClick={() => void test()}>Send test event</Button></div>
          </form>
          {def.testNote && <p className="text-xs text-zinc-500">{def.testNote} Save first — the test uses the saved credentials.</p>}
          {result && <TestResultView result={result} />}
        </div>
      ))(settings.data)}
    </RequireRole>
  );
}
