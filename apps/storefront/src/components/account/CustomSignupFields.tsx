"use client";

import type { SignupSection } from "@/types/api";

export type Answers = Record<string, string | number | boolean | string[]>;
const base = "h-11 w-full rounded-xl border bg-white px-3 text-sm text-secondary placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:bg-zinc-50";

/** Client-side pass over the required rules (the API re-validates against the live form). */
export function missingRequired(sections: SignupSection[], answers: Answers): Record<string, string> {
  const e: Record<string, string> = {};
  for (const f of sections.flatMap((s) => s.fields)) {
    const v = answers[f.id];
    const empty = v === undefined || v === "" || (Array.isArray(v) && v.length === 0) || (f.type === "toggle" && v !== true);
    if (f.required && empty) e[f.id] = `${f.label} is required`;
  }
  return e;
}
/** Only the answered fields go to the API. */
export const cleanAnswers = (answers: Answers): Answers => Object.fromEntries(Object.entries(answers).filter(([, v]) => !(v === "" || (Array.isArray(v) && v.length === 0))));

export function CustomSignupFields({ sections, answers, errors, disabled, onChange }: { sections: SignupSection[]; answers: Answers; errors: Record<string, string>; disabled?: boolean; onChange: (id: string, v: string | number | boolean | string[]) => void }) {
  if (!sections.some((s) => s.fields.length)) return null;
  return (
    <>
      {sections.filter((s) => s.fields.length).map((s) => (
        <fieldset key={s.id} className="space-y-4 border-t border-zinc-100 pt-4">
          {s.title && <legend className="font-display text-base font-bold text-secondary">{s.title}</legend>}
          {s.fields.map((f) => {
            const err = errors[f.id];
            const v = answers[f.id];
            const id = `cf-${f.id}`;
            const cls = `${base} ${err ? "border-error" : "border-zinc-300"}`;
            return (
              <div key={f.id} className="text-sm">
                {f.type !== "toggle" && <label htmlFor={id} className="mb-1 block font-medium text-zinc-700">{f.label}{f.required && <span className="text-error"> *</span>}</label>}
                {f.type === "textarea" ? <textarea id={id} rows={3} disabled={disabled} placeholder={f.placeholder} value={String(v ?? "")} onChange={(e) => onChange(f.id, e.target.value)} className={`${cls} h-auto py-2`} aria-invalid={!!err} />
                  : f.type === "select" ? <select id={id} disabled={disabled} value={String(v ?? "")} onChange={(e) => onChange(f.id, e.target.value)} className={cls} aria-invalid={!!err}><option value="">{f.placeholder || "Select…"}</option>{f.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
                  : f.type === "radio" ? <div role="radiogroup" aria-label={f.label} className="space-y-1.5">{f.options.map((o) => <label key={o} className="flex items-center gap-2"><input type="radio" name={id} disabled={disabled} checked={v === o} onChange={() => onChange(f.id, o)} className="h-4 w-4 accent-primary" />{o}</label>)}</div>
                  : f.type === "checkbox" ? <div className="space-y-1.5">{f.options.map((o) => { const cur = Array.isArray(v) ? v : []; return <label key={o} className="flex items-center gap-2"><input type="checkbox" disabled={disabled} checked={cur.includes(o)} onChange={(e) => onChange(f.id, e.target.checked ? [...cur, o] : cur.filter((x) => x !== o))} className="h-4 w-4 accent-primary" />{o}</label>; })}</div>
                  : f.type === "toggle" ? <label className="flex cursor-pointer items-center justify-between gap-3"><span className="font-medium text-zinc-700">{f.label}{f.required && <span className="text-error"> *</span>}</span><span className="relative inline-flex h-6 w-11 shrink-0 items-center"><input id={id} type="checkbox" role="switch" disabled={disabled} checked={v === true} onChange={(e) => onChange(f.id, e.target.checked)} className="peer sr-only" /><span className="h-6 w-11 rounded-full bg-zinc-300 transition-colors peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary/40" /><span className="absolute left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" /></span></label>
                  : <input id={id} disabled={disabled} type={f.type === "date" ? "date" : f.type === "number" ? "number" : f.type === "email" ? "email" : f.type === "phone" ? "tel" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} placeholder={f.placeholder} value={String(v ?? "")} onChange={(e) => onChange(f.id, f.type === "number" && e.target.value !== "" ? Number(e.target.value) : e.target.value)} className={cls} aria-invalid={!!err} />}
                {f.helpText && !err && <p className="mt-1 text-xs text-zinc-500">{f.helpText}</p>}
                {err && <p role="alert" className="mt-1 text-xs text-error">{err}</p>}
              </div>
            );
          })}
        </fieldset>
      ))}
    </>
  );
}
