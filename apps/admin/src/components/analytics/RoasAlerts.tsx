"use client";

import { Bell, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input, Select } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { ALERT_METRICS, createAlertRule, deleteAlertRule, listAlertRules, ROAS_PLATFORMS, testAlertRule, updateAlertRule, type AlertInput, type AlertRule, type RoasPlatform } from "@/lib/api/roas";
import { formatDateTime } from "@/lib/format";

const UNIT: Record<string, string> = { roas: "x", poas: "x", mer: "x", roi: "%", acos: "%", cpa: "₹" };
const unit = (m: string, v: string | number) => (m === "cpa" ? `₹${Number(v)}` : `${Number(v)}${UNIT[m] ?? ""}`);
const WINDOWS = [1, 3, 7], COOLDOWNS = [1, 6, 12, 24, 48];

interface Form { name: string; metric: AlertRule["metric"]; platform: "" | RoasPlatform; condition: "BELOW" | "ABOVE"; threshold: string; windowDays: number; email: boolean; whatsapp: boolean; recipients: string; cooldownHours: number }
const blank: Form = { name: "", metric: "roas", platform: "", condition: "BELOW", threshold: "", windowDays: 1, email: true, whatsapp: false, recipients: "", cooldownHours: 24 };
const toForm = (r: AlertRule): Form => ({ name: r.name, metric: r.metric, platform: r.platform ?? "", condition: r.condition, threshold: String(Number(r.threshold)), windowDays: r.windowDays, email: r.channels.includes("email"), whatsapp: r.channels.includes("whatsapp"), recipients: r.recipients.join(", "), cooldownHours: r.cooldownHours });

function validate(f: Form): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.name.trim()) e.name = "Give the alert a name";
  if (f.threshold.trim() === "" || !Number.isFinite(Number(f.threshold))) e.threshold = "Enter a number";
  if (!f.email && !f.whatsapp) e.channels = "Pick at least one channel";
  const rec = f.recipients.split(",").map((s) => s.trim()).filter(Boolean);
  if (!rec.length) e.recipients = "Add at least one recipient";
  else if (f.email && !rec.some((r) => r.includes("@"))) e.recipients = "Email alerts need at least one email address";
  else if (f.whatsapp && !rec.some((r) => /^\+?[\d\s\-()]{10,18}$/.test(r))) e.recipients = "WhatsApp alerts need at least one phone number with country code";
  return e;
}

export function RoasAlerts() {
  const { addToast } = useToast();
  const { data, error, isLoading, mutate } = useSWR("roas-alerts", () => unwrap(listAlertRules()), { revalidateOnFocus: false });
  const [editing, setEditing] = useState<AlertRule | "new" | null>(null);
  const [form, setForm] = useState<Form>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [del, setDel] = useState<AlertRule | null>(null);

  const open = (r: AlertRule | "new") => { setEditing(r); setForm(r === "new" ? blank : toForm(r)); setErrors({}); };
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const body = (): Partial<AlertInput> => ({
    name: form.name.trim(), metric: form.metric, condition: form.condition, threshold: Number(form.threshold), windowDays: form.windowDays, cooldownHours: form.cooldownHours,
    channels: [...(form.email ? ["email" as const] : []), ...(form.whatsapp ? ["whatsapp" as const] : [])], recipients: form.recipients.split(",").map((s) => s.trim()).filter(Boolean),
    ...(form.platform ? { platform: form.platform } : {}),
  });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const v = validate(form); setErrors(v);
    if (Object.keys(v).length) return;
    setSaving(true);
    // Editing: platform "All" must clear the stored platform, which a missing field would not.
    const payload = editing !== "new" && editing && !form.platform ? { ...body(), platform: null as unknown as undefined } : body();
    const r = editing === "new" || !editing ? await createAlertRule(payload) : await updateAlertRule(editing.id, payload);
    setSaving(false);
    if (r.error) return addToast(r.error.message, "error");
    addToast("Alert saved", "success"); setEditing(null); void mutate();
  };
  const test = async (id: string) => {
    setTesting(id);
    const r = await testAlertRule(id);
    setTesting(null);
    if (r.error) return addToast(r.error.message, "error");
    const bad = r.data.results.filter((x) => !x.ok);
    if (!r.data.results.length) addToast("Nothing to send: no recipient matches the selected channels.", "error");
    else if (bad.length) addToast(`${r.data.results.length - bad.length} sent, ${bad.length} failed: ${bad.map((b) => `${b.channel} ${b.error ?? ""}`).join("; ")}`, "error");
    else addToast(`Test sent to ${r.data.results.length} recipient(s)`, "success");
  };
  const toggle = async (r: AlertRule, isActive: boolean) => { const res = await updateAlertRule(r.id, { isActive }); if (res.error) addToast(res.error.message, "error"); void mutate(); };

  return (
    <>
      <div className="mb-4 flex items-center justify-between"><p className="text-sm text-zinc-500">Get notified when a metric crosses a threshold. Rules are checked once a day after the nightly sync.</p><Button onClick={() => open("new")}><Plus className="mr-2 h-4 w-4" aria-hidden />Add alert</Button></div>
      {error ? <p role="alert" className="text-sm text-error">{(error as Error).message}</p> : null}
      {isLoading ? <Skeleton className="h-32" /> : !data?.length ? <EmptyState icon={Bell} heading="No alert rules yet" subtext="Add one to be told when ROAS drops or CPA climbs." action={<Button onClick={() => open("new")}>Add alert</Button>} /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map((r) => (
            <div key={r.id} className="card p-4">
              <div className="flex items-start justify-between gap-3">
                <div><h3 className="font-display font-bold text-secondary">{r.name}</h3>
                  <p className="mt-1 text-sm text-zinc-600"><b>{r.metric.toUpperCase()}</b> {r.condition === "BELOW" ? "below" : "above"} <b>{unit(r.metric, r.threshold)}</b> · {r.platform ? r.platform[0] + r.platform.slice(1).toLowerCase() : "All platforms"} · {r.windowDays}-day window</p></div>
                <Switch checked={r.isActive} onCheckedChange={(v) => toggle(r, v)} label={`${r.name} active`} />
              </div>
              <p className="mt-2 text-xs text-zinc-500">Notify via {r.channels.join(" + ")} · {r.recipients.length} recipient{r.recipients.length === 1 ? "" : "s"} · cooldown {r.cooldownHours}h{r.lastFiredAt ? ` · last fired ${formatDateTime(r.lastFiredAt)}` : ""}</p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => open(r)}><Pencil className="mr-1 h-3.5 w-3.5" aria-hidden />Edit</Button>
                <Button size="sm" variant="outline" loading={testing === r.id} onClick={() => test(r.id)}><Send className="mr-1 h-3.5 w-3.5" aria-hidden />Test</Button>
                <Button size="sm" variant="outline" onClick={() => setDel(r)}><Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden />Delete</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} title={editing === "new" ? "Add alert" : "Edit alert"} description="Thresholds: ROAS, PoAS and MER in x (2.5 = 2.5x), ROI and ACoS in %, CPA in ₹.">
        <form onSubmit={save} className="space-y-3" noValidate>
          <Input label="Name" value={form.name} onChange={(e) => set("name", e.target.value)} error={errors.name} maxLength={120} />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Metric" value={form.metric} onChange={(e) => set("metric", e.target.value as Form["metric"])}>{ALERT_METRICS.map((m) => <option key={m} value={m}>{m === "poas" ? "PoAS" : m === "acos" ? "ACoS" : m.toUpperCase()}</option>)}</Select>
            <Select label="Platform" value={form.platform} onChange={(e) => set("platform", e.target.value as Form["platform"])}><option value="">All</option>{ROAS_PLATFORMS.map((p) => <option key={p} value={p}>{p[0]}{p.slice(1).toLowerCase()}</option>)}</Select>
            <Select label="Condition" value={form.condition} onChange={(e) => set("condition", e.target.value as Form["condition"])}><option value="BELOW">Below</option><option value="ABOVE">Above</option></Select>
            <Input label={`Threshold (${UNIT[form.metric]})`} type="number" step="any" value={form.threshold} onChange={(e) => set("threshold", e.target.value)} error={errors.threshold} />
            <Select label="Window" value={form.windowDays} onChange={(e) => set("windowDays", Number(e.target.value))}>{WINDOWS.map((w) => <option key={w} value={w}>{w} day{w > 1 ? "s" : ""}</option>)}</Select>
            <Select label="Cooldown" value={form.cooldownHours} onChange={(e) => set("cooldownHours", Number(e.target.value))}>{COOLDOWNS.map((c) => <option key={c} value={c}>{c}h</option>)}</Select>
          </div>
          <fieldset><legend className="mb-1 text-sm font-medium text-secondary">Notify via</legend>
            <label className="mr-4 inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={form.email} onChange={(e) => set("email", e.target.checked)} />Email</label>
            <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={form.whatsapp} onChange={(e) => set("whatsapp", e.target.checked)} />WhatsApp</label>
            {errors.channels && <p role="alert" className="mt-1 text-xs text-error">{errors.channels}</p>}
          </fieldset>
          <Input label="Recipients" hint="Comma-separated emails and/or WhatsApp numbers with country code" value={form.recipients} onChange={(e) => set("recipients", e.target.value)} error={errors.recipients} />
          <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" loading={saving}>Save alert</Button></div>
        </form>
      </Modal>
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Delete this alert?" description={del ? `“${del.name}” will stop firing.` : undefined} confirmLabel="Delete" destructive onConfirm={async () => { if (!del) return; const r = await deleteAlertRule(del.id); if (r.error) addToast(r.error.message, "error"); else { addToast("Alert deleted", "success"); void mutate(); } }} />
    </>
  );
}
