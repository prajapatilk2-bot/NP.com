"use client";

import { Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/FormField";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { updateCategorySeo, updateProductSeo, type FaqItem } from "@/lib/api/seo";

interface Initial { metaTitle: string; metaDescription: string; ogImage: string; canonicalUrl?: string; metaKeywords?: string; faqItems?: unknown }
interface Props { kind: "product" | "category"; id: string; name: string; descriptionSource: string; initial: Initial; onSaved?: () => void }

const strip = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const isUrl = (v: string) => v === "" || /^https?:\/\/\S+$/.test(v);
const toFaq = (v: unknown): FaqItem[] => (Array.isArray(v) ? v.filter((x): x is FaqItem => !!x && typeof x.question === "string" && typeof x.answer === "string") : []);

/** SEO fields for one product or category. Saves independently of the main form via PATCH …/seo. */
export function SeoPanel({ kind, id, name, descriptionSource, initial, onSaved }: Props) {
  const { addToast } = useToast();
  const [v, setV] = useState({ metaTitle: initial.metaTitle, metaDescription: initial.metaDescription, ogImage: initial.ogImage, canonicalUrl: initial.canonicalUrl ?? "", metaKeywords: initial.metaKeywords ?? "" });
  const [faq, setFaq] = useState<FaqItem[]>(toFaq(initial.faqItems));
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => { setV((p) => ({ ...p, [k]: e.target.value })); setDirty(true); };
  const autoDesc = useMemo(() => (strip(descriptionSource).slice(0, 160) || (kind === "category" ? `Shop ${name} supplements at NutroPact.` : "")), [descriptionSource, kind, name]);
  const errs = { ogImage: isUrl(v.ogImage) ? undefined : "Enter a valid http(s) URL", canonicalUrl: isUrl(v.canonicalUrl) ? undefined : "Enter a valid http(s) URL" };
  const faqBad = faq.some((f) => (f.question.trim() === "") !== (f.answer.trim() === ""));
  const invalid = !!errs.ogImage || (kind === "product" && !!errs.canonicalUrl) || faqBad;

  const save = async () => {
    setSaving(true);
    const items = faq.filter((f) => f.question.trim() && f.answer.trim()).map((f) => ({ question: f.question.trim(), answer: f.answer.trim() }));
    const common = { metaTitle: v.metaTitle.trim(), metaDescription: v.metaDescription.trim(), ogImage: v.ogImage.trim(), faqItems: items };
    const r = kind === "product" ? await updateProductSeo(id, { ...common, canonicalUrl: v.canonicalUrl.trim(), metaKeywords: v.metaKeywords.trim() }) : await updateCategorySeo(id, common);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    setDirty(false);
    setFaq(items);
    addToast("SEO saved", "success");
    onSaved?.();
  };

  return (
    <div className="space-y-4" data-testid="seo-panel">
      <Input label="Meta title" placeholder={name} hint={`${v.metaTitle.length}/60 recommended — blank uses the ${kind} name`} maxLength={120} value={v.metaTitle} onChange={set("metaTitle")} />
      <Textarea label="Meta description" rows={3} placeholder={autoDesc} maxLength={320} value={v.metaDescription} onChange={set("metaDescription")}
        hint={`${v.metaDescription.length}/160${v.metaDescription.length > 160 ? " — search engines will truncate this" : ""}`} />
      <Input label="OG image URL" placeholder="https://…" value={v.ogImage} onChange={set("ogImage")} error={errs.ogImage} />
      {kind === "product" && <>
        <Input label="Canonical URL (optional)" placeholder="https://…" value={v.canonicalUrl} onChange={set("canonicalUrl")} error={errs.canonicalUrl} />
        <Input label="Meta keywords (optional)" maxLength={300} value={v.metaKeywords} onChange={set("metaKeywords")} />
      </>}

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-bold text-secondary">FAQ Items</h3>
          <Button size="sm" variant="outline" type="button" disabled={faq.length >= 30} onClick={() => { setFaq((f) => [...f, { question: "", answer: "" }]); setDirty(true); }}><Plus className="h-4 w-4" aria-hidden /> Add FAQ</Button>
        </div>
        {faq.length === 0 ? <p className="rounded-lg border border-dashed border-zinc-300 p-4 text-center text-sm text-zinc-500">No FAQs yet. FAQs appear on the storefront and as FAQPage structured data for answer engines.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-zinc-500"><th className="pb-1 pr-2 font-medium">Question</th><th className="pb-1 pr-2 font-medium">Answer</th><th className="w-20 pb-1" /></tr></thead>
            <tbody>
              {faq.map((f, i) => (
                <tr key={i} className="align-top">
                  <td className="pb-2 pr-2"><Input aria-label={`Question ${i + 1}`} value={f.question} maxLength={300} onChange={(e) => { setFaq((l) => l.map((x, j) => (j === i ? { ...x, question: e.target.value } : x))); setDirty(true); }} /></td>
                  <td className="pb-2 pr-2"><Textarea aria-label={`Answer ${i + 1}`} rows={2} value={f.answer} maxLength={2000} onChange={(e) => { setFaq((l) => l.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x))); setDirty(true); }} /></td>
                  <td className="pb-2"><Button size="sm" variant="outline" type="button" aria-label={`Remove FAQ ${i + 1}`} onClick={() => { setFaq((l) => l.filter((_, j) => j !== i)); setDirty(true); }}><Trash2 className="h-4 w-4" aria-hidden /> Remove</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {faqBad && <p role="alert" className="mt-1 text-xs text-error">Each FAQ needs both a question and an answer.</p>}
      </div>

      <RequireRole role={WRITE_ROLES}>
        <div className="flex justify-end"><Button type="button" loading={saving} disabled={!dirty || invalid || saving} onClick={save}>Save SEO</Button></div>
      </RequireRole>
    </div>
  );
}
