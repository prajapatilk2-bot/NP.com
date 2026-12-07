"use client";

import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/context/ToastContext";
import { updateSettings } from "@/lib/api/settings";
import type { SettingsMap } from "@/types/api";

// Mirrors apps/api/src/modules/settings/signup-schema.ts (the API validates again on save and at registration).
const TYPES = [
  { value: "text", label: "Text (single line)" }, { value: "textarea", label: "Text area (paragraph)" }, { value: "number", label: "Number" }, { value: "email", label: "Email" },
  { value: "phone", label: "Phone" }, { value: "select", label: "Dropdown (choose one)" }, { value: "radio", label: "Radio buttons (choose one)" }, { value: "checkbox", label: "Checkboxes (choose many)" },
  { value: "date", label: "Date" }, { value: "toggle", label: "Yes / No toggle" },
] as const;
type FieldType = (typeof TYPES)[number]["value"];
const CHOICE: FieldType[] = ["select", "radio", "checkbox"];
const NO_PLACEHOLDER: FieldType[] = ["checkbox", "radio", "toggle"];
const MAX_SECTIONS = 5, MAX_FIELDS = 20;

interface Field { id: string; label: string; type: FieldType; required: boolean; placeholder: string; helpText: string; options: string[]; order: number }
interface Section { id: string; title: string; order: number; fields: Field[] }
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
const BUILT_IN = ["Full name", "Email", "Mobile number", "Password", "Marketing consent", "WhatsApp consent"];
const BUILT_IN_INPUTS = 4;

function parse(raw: string | undefined): Section[] {
  try {
    const d = JSON.parse(raw || "[]") as Section[];
    return Array.isArray(d) ? d.map((s, i) => ({ id: s.id || uid("sec"), title: s.title ?? "", order: i + 1, fields: (s.fields ?? []).map((f, j) => ({ id: f.id || uid("fld"), label: f.label ?? "", type: (TYPES.some((t) => t.value === f.type) ? f.type : "text") as FieldType, required: !!f.required, placeholder: f.placeholder ?? "", helpText: f.helpText ?? "", options: f.options ?? [], order: j + 1 })) })) : [];
  } catch { return []; }
}
const serialise = (sections: Section[]) => JSON.stringify(sections.map((s, i) => ({ ...s, order: i + 1, fields: s.fields.map((f, j) => ({ ...f, order: j + 1, options: CHOICE.includes(f.type) ? f.options : [], placeholder: NO_PLACEHOLDER.includes(f.type) ? "" : f.placeholder })) })));
const move = <T,>(a: T[], i: number, d: -1 | 1): T[] => { const j = i + d; if (j < 0 || j >= a.length) return a; const c = [...a]; [c[i], c[j]] = [c[j]!, c[i]!]; return c; };

type Errors = Record<string, string>;
function validate(sections: Section[]): Errors {
  const e: Errors = {};
  if (sections.length > MAX_SECTIONS) e._form = `At most ${MAX_SECTIONS} sections.`;
  for (const s of sections) {
    if (s.fields.length > MAX_FIELDS) e[s.id] = `At most ${MAX_FIELDS} fields per section.`;
    for (const f of s.fields) {
      if (!f.label.trim()) e[f.id] = "Label is required.";
      else if (CHOICE.includes(f.type) && f.options.map((o) => o.trim()).filter(Boolean).length < 2) e[f.id] = "Add at least 2 options (one per line).";
    }
  }
  return e;
}

export function RegistrationFormTab({ settings, onSaved }: { settings: SettingsMap; onSaved: (next: SettingsMap) => void }) {
  const { addToast } = useToast();
  const [sections, setSections] = useState<Section[]>(() => parse(settings["signup.form_schema"]));
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<Section | null>(null);
  const [verify, setVerify] = useState({ email: settings["signup.email_verify_required"] === "true", phone: settings["signup.phone_otp_required"] === "true" });
  const [savingVerify, setSavingVerify] = useState<"email" | "phone" | null>(null);

  const patchSection = (id: string, p: Partial<Section>) => setSections((c) => c.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const patchField = (sid: string, fid: string, p: Partial<Field>) => setSections((c) => c.map((s) => (s.id === sid ? { ...s, fields: s.fields.map((f) => (f.id === fid ? { ...f, ...p } : f)) } : s)));

  const toggleVerify = async (which: "email" | "phone", on: boolean) => {
    const key = which === "email" ? "signup.email_verify_required" : "signup.phone_otp_required";
    setSavingVerify(which); setVerify((v) => ({ ...v, [which]: on }));
    const r = await updateSettings({ [key]: on ? "true" : "false" });
    setSavingVerify(null);
    if (r.error) { setVerify((v) => ({ ...v, [which]: !on })); addToast(r.error.message, "error"); } else { addToast("Verification setting saved", "success"); onSaved(r.data); }
  };

  const save = async () => {
    const e = validate(sections);
    setErrors(e);
    if (Object.keys(e).length) { addToast("Fix the highlighted fields first", "error"); return; }
    setSaving(true);
    const r = await updateSettings({ "signup.form_schema": sections.length ? serialise(sections) : "" });
    setSaving(false);
    if (r.error) { setErrors({ _form: r.error.message }); addToast(r.error.message, "error"); } else { addToast("Registration form saved", "success"); onSaved(r.data); }
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* A — verification */}
      <div className="card space-y-4 p-5">
        <h3 className="font-semibold text-secondary">Verification</h3>
        <div className="flex items-start justify-between gap-4">
          <div><p className="text-sm font-medium text-secondary">Require email verification</p><p className="text-xs text-zinc-500">Customers must verify their email address before they can log in.</p></div>
          <Switch checked={verify.email} disabled={savingVerify === "email"} onCheckedChange={(v) => void toggleVerify("email", v)} />
        </div>
        <div className="flex items-start justify-between gap-4">
          <div><p className="text-sm font-medium text-secondary">Require phone OTP verification</p><p className="text-xs text-zinc-500">A one-time code is sent to the phone number to verify it.</p></div>
          <Switch checked={verify.phone} disabled={savingVerify === "phone"} onCheckedChange={(v) => void toggleVerify("phone", v)} />
        </div>
        {(verify.email || verify.phone) && <p className="rounded bg-zinc-50 p-2 text-xs text-zinc-600">{verify.email && "Email verification needs SMTP configured under Settings → Email. "}{verify.phone && "Phone OTPs are sent through your SMS provider (with WhatsApp fallback). "}Only customers who register after you switch this on are affected.</p>}
      </div>

      {/* B — fields */}
      <div className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-secondary">Custom form fields</h3>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setPreview((p) => !p)}>{preview ? <><EyeOff className="h-4 w-4" /> Edit</> : <><Eye className="h-4 w-4" /> Preview</>}</Button>
            {!preview && <Button variant="outline" size="sm" disabled={sections.length >= MAX_SECTIONS} onClick={() => setSections((c) => [...c, { id: uid("sec"), title: "", order: c.length + 1, fields: [] }])}><Plus className="h-4 w-4" /> Add section</Button>}
            <Button size="sm" loading={saving} onClick={() => void save()}>Save form</Button>
          </div>
        </div>
        {errors._form && <p role="alert" className="text-sm text-error">{errors._form}</p>}

        {preview ? <Preview sections={sections} /> : (
          <>
            <p className="text-xs text-zinc-500">The built-in fields ({BUILT_IN.join(", ")}) always appear first and can&apos;t be removed. Your sections appear after Password and before the consent checkboxes. Up to {MAX_SECTIONS} sections, {MAX_FIELDS} fields each.</p>
            {sections.length === 0 && <p className="rounded-lg border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500">No custom fields yet. Click “Add section” to start.</p>}
            {sections.map((s, si) => (
              <div key={s.id} className="rounded-xl border border-zinc-200">
                <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 bg-zinc-50 p-3">
                  <Button variant="ghost" size="icon" aria-label={collapsed[s.id] ? "Expand section" : "Collapse section"} onClick={() => setCollapsed((c) => ({ ...c, [s.id]: !c[s.id] }))}>{collapsed[s.id] ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</Button>
                  <div className="min-w-[10rem] flex-1"><Input aria-label="Section title" placeholder="e.g. Personal Details" value={s.title} onChange={(e) => patchSection(s.id, { title: e.target.value })} /></div>
                  <Button variant="ghost" size="icon" aria-label="Move section up" disabled={si === 0} onClick={() => setSections((c) => move(c, si, -1))}><ArrowUp className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" aria-label="Move section down" disabled={si === sections.length - 1} onClick={() => setSections((c) => move(c, si, 1))}><ArrowDown className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" aria-label="Delete section" onClick={() => (s.fields.length ? setToDelete(s) : setSections((c) => c.filter((x) => x.id !== s.id)))}><Trash2 className="h-4 w-4 text-error" /></Button>
                </div>
                {!collapsed[s.id] && (
                  <div className="space-y-3 p-3">
                    {errors[s.id] && <p role="alert" className="text-xs text-error">{errors[s.id]}</p>}
                    {s.fields.map((f, fi) => (
                      <div key={f.id} className={`space-y-3 rounded-lg border p-3 ${errors[f.id] ? "border-error" : "border-zinc-200"}`}>
                        <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
                          <Input label="Label *" value={f.label} error={errors[f.id]} onChange={(e) => patchField(s.id, f.id, { label: e.target.value })} />
                          <Select label="Type" value={f.type} onChange={(e) => patchField(s.id, f.id, { type: e.target.value as FieldType })}>{TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select>
                        </div>
                        {!NO_PLACEHOLDER.includes(f.type) && <Input label="Placeholder" value={f.placeholder} onChange={(e) => patchField(s.id, f.id, { placeholder: e.target.value })} />}
                        <Input label="Help text" value={f.helpText} onChange={(e) => patchField(s.id, f.id, { helpText: e.target.value })} />
                        {CHOICE.includes(f.type) && <Textarea label="Options (one per line)" rows={4} value={f.options.join("\n")} onChange={(e) => patchField(s.id, f.id, { options: e.target.value.split("\n") })} />}
                        <div className="flex items-center justify-between">
                          <Switch label="Required" checked={f.required} onCheckedChange={(v) => patchField(s.id, f.id, { required: v })} />
                          <div className="flex gap-1">
                            <Button variant="ghost" size="icon" aria-label="Move field up" disabled={fi === 0} onClick={() => patchSection(s.id, { fields: move(s.fields, fi, -1) })}><ArrowUp className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" aria-label="Move field down" disabled={fi === s.fields.length - 1} onClick={() => patchSection(s.id, { fields: move(s.fields, fi, 1) })}><ArrowDown className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" aria-label="Delete field" onClick={() => patchSection(s.id, { fields: s.fields.filter((x) => x.id !== f.id) })}><Trash2 className="h-4 w-4 text-error" /></Button>
                          </div>
                        </div>
                      </div>
                    ))}
                    <Button variant="outline" size="sm" disabled={s.fields.length >= MAX_FIELDS} onClick={() => patchSection(s.id, { fields: [...s.fields, { id: uid("fld"), label: "", type: "text", required: false, placeholder: "", helpText: "", options: [], order: s.fields.length + 1 }] })}><Plus className="h-4 w-4" /> Add field</Button>
                  </div>
                )}
              </div>
            ))}
          </>
        )}
      </div>

      <ConfirmDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)} destructive title="Delete section?" confirmLabel="Delete section"
        description={<>“{toDelete?.title || "Untitled section"}” and its {toDelete?.fields.length} field(s) will be removed from the form (after you click Save form). Answers already collected are kept.</>}
        onConfirm={() => { setSections((c) => c.filter((x) => x.id !== toDelete!.id)); setToDelete(null); }} />
    </div>
  );
}

const ro = "h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm";
function Preview({ sections }: { sections: Section[] }) {
  return (
    <div className="space-y-4 rounded-xl border border-zinc-200 p-4" aria-label="Form preview">
      <p className="text-xs text-zinc-500">This is how the form looks to customers (read-only).</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {BUILT_IN.slice(0, BUILT_IN_INPUTS).map((l) => <label key={l} className="block text-sm"><span className="mb-1 flex items-center justify-between font-medium text-zinc-500">{l}<span className="rounded bg-zinc-100 px-1.5 text-[10px] font-semibold uppercase text-zinc-500">Built-in field</span></span><input disabled className={`${ro} bg-zinc-50`} /></label>)}
      </div>
      {sections.map((s) => (
        <fieldset key={s.id} className="space-y-3 border-t border-zinc-100 pt-3">
          {s.title && <legend className="font-display text-base font-bold text-secondary">{s.title}</legend>}
          {s.fields.map((f) => (
            <div key={f.id} className="text-sm">
              <label className="mb-1 block font-medium text-zinc-700">{f.label || <em className="text-zinc-400">Untitled field</em>}{f.required && <span className="text-error"> *</span>}</label>
              {f.type === "textarea" ? <textarea readOnly rows={3} placeholder={f.placeholder} className={`${ro} h-auto py-2`} />
                : f.type === "select" ? <select disabled className={ro}><option>{f.placeholder || "Select…"}</option>{f.options.filter(Boolean).map((o) => <option key={o}>{o}</option>)}</select>
                : f.type === "radio" || f.type === "checkbox" ? <div className="space-y-1">{f.options.filter(Boolean).map((o) => <label key={o} className="flex items-center gap-2"><input type={f.type} disabled name={f.id} />{o}</label>)}</div>
                : f.type === "toggle" ? <label className="flex items-center gap-2"><input type="checkbox" disabled /> Yes</label>
                : <input readOnly type={f.type === "date" ? "date" : f.type === "number" ? "number" : f.type === "email" ? "email" : f.type === "phone" ? "tel" : "text"} placeholder={f.placeholder} className={ro} />}
              {f.helpText && <p className="mt-1 text-xs text-zinc-500">{f.helpText}</p>}
            </div>
          ))}
        </fieldset>
      ))}
      <div className="space-y-1 border-t border-zinc-100 pt-3 text-sm text-zinc-500">{BUILT_IN.slice(BUILT_IN_INPUTS).map((l) => <label key={l} className="flex items-center gap-2"><input type="checkbox" disabled /> {l} <span className="rounded bg-zinc-100 px-1.5 text-[10px] font-semibold uppercase">Built-in field</span></label>)}</div>
    </div>
  );
}
