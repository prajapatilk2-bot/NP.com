/** The admin-designed extra signup fields (settings key signup.form_schema). Shared by settings validation and registration. */
export const FIELD_TYPES = ["text", "textarea", "number", "email", "phone", "select", "radio", "checkbox", "date", "toggle"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export interface SignupField { id: string; label: string; type: FieldType; required: boolean; placeholder: string; helpText: string; options: string[]; order: number }
export interface SignupSection { id: string; title: string; order: number; fields: SignupField[] }

export const MAX_SECTIONS = 5;
export const MAX_FIELDS_PER_SECTION = 20;
const CHOICE: readonly FieldType[] = ["select", "radio", "checkbox"];
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function parseSignupSchema(raw: string): { ok: true; sections: SignupSection[] } | { ok: false; error: string } {
  if (!raw.trim()) return { ok: true, sections: [] };
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return { ok: false, error: "must be valid JSON" }; }
  if (!Array.isArray(data)) return { ok: false, error: "must be an array of sections" };
  if (data.length > MAX_SECTIONS) return { ok: false, error: `at most ${MAX_SECTIONS} sections` };
  const seen = new Set<string>();
  const sections: SignupSection[] = [];
  for (const [si, s] of (data as Record<string, unknown>[]).entries()) {
    if (!s || typeof s !== "object" || !ID.test(String(s.id ?? ""))) return { ok: false, error: `section ${si + 1}: invalid id` };
    if (typeof s.title !== "string" || s.title.length > 120) return { ok: false, error: `section ${si + 1}: title must be text up to 120 characters` };
    if (!Array.isArray(s.fields)) return { ok: false, error: `section ${si + 1}: fields must be an array` };
    if (s.fields.length > MAX_FIELDS_PER_SECTION) return { ok: false, error: `section ${si + 1}: at most ${MAX_FIELDS_PER_SECTION} fields` };
    const fields: SignupField[] = [];
    for (const [fi, f] of (s.fields as Record<string, unknown>[]).entries()) {
      const where = `section ${si + 1}, field ${fi + 1}`;
      if (!f || typeof f !== "object" || !ID.test(String(f.id ?? ""))) return { ok: false, error: `${where}: invalid id` };
      if (seen.has(String(f.id))) return { ok: false, error: `${where}: duplicate field id` };
      seen.add(String(f.id));
      if (typeof f.label !== "string" || !f.label.trim() || f.label.length > 200) return { ok: false, error: `${where}: label is required (max 200 characters)` };
      if (!(FIELD_TYPES as readonly string[]).includes(String(f.type))) return { ok: false, error: `${where}: unknown type "${String(f.type)}"` };
      const options = Array.isArray(f.options) ? (f.options as unknown[]).map((o) => String(o).trim()).filter(Boolean) : [];
      if (CHOICE.includes(f.type as FieldType) && options.length < 2) return { ok: false, error: `${where}: ${String(f.type)} needs at least 2 options` };
      if (options.length > 50 || options.some((o) => o.length > 120)) return { ok: false, error: `${where}: up to 50 options of 120 characters` };
      fields.push({ id: String(f.id), label: f.label.trim(), type: f.type as FieldType, required: f.required === true, placeholder: typeof f.placeholder === "string" ? f.placeholder.slice(0, 200) : "", helpText: typeof f.helpText === "string" ? f.helpText.slice(0, 300) : "", options, order: Number(f.order) || fi + 1 });
    }
    sections.push({ id: String(s.id), title: s.title.trim(), order: Number(s.order) || si + 1, fields });
  }
  return { ok: true, sections };
}

/** Validates + normalises customer answers against the live schema. Unknown ids are dropped; required/typed rules enforced. */
export function validateAnswers(sections: SignupSection[], answers: Record<string, unknown> | undefined): { ok: true; values: Record<string, string | number | boolean | string[]> } | { ok: false; errors: Record<string, string> } {
  const a = answers && typeof answers === "object" ? answers : {};
  const values: Record<string, string | number | boolean | string[]> = {};
  const errors: Record<string, string> = {};
  for (const f of sections.flatMap((s) => s.fields)) {
    const v = a[f.id];
    const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (f.type === "toggle" && v === false);
    if (empty) {
      if (f.required) errors[f.id] = `${f.label} is required`;
      else if (f.type === "toggle") values[f.id] = false;
      continue;
    }
    switch (f.type) {
      case "text": case "textarea": case "phone": case "email": case "date": {
        if (typeof v !== "string" || v.length > (f.type === "textarea" ? 2000 : 300)) { errors[f.id] = `${f.label} is invalid`; break; }
        const t = v.trim();
        if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) errors[f.id] = `${f.label} must be a valid email`;
        else if (f.type === "phone" && !/^\+?\d{10,15}$/.test(t)) errors[f.id] = `${f.label} must be a valid phone number`;
        else if (f.type === "date" && !(/^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t)))) errors[f.id] = `${f.label} must be a valid date`;
        else values[f.id] = t;
        break;
      }
      case "number": {
        const n = typeof v === "number" ? v : Number(v);
        if (!Number.isFinite(n)) errors[f.id] = `${f.label} must be a number`; else values[f.id] = n;
        break;
      }
      case "select": case "radio":
        if (typeof v === "string" && f.options.includes(v)) values[f.id] = v; else errors[f.id] = `${f.label}: choose one of the listed options`;
        break;
      case "checkbox":
        if (Array.isArray(v) && v.every((x) => typeof x === "string" && f.options.includes(x))) values[f.id] = [...new Set(v as string[])]; else errors[f.id] = `${f.label}: choose from the listed options`;
        break;
      case "toggle":
        if (typeof v === "boolean") values[f.id] = v; else errors[f.id] = `${f.label} is invalid`;
        break;
    }
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, values };
}
