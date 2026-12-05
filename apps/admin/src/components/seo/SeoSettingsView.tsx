"use client";

import { AlertTriangle, Check, Copy, Minus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { getSeoSettings, updateSeoSettings } from "@/lib/api/seo";

type Field = { key: string; label: string; hint?: string; multiline?: boolean; type?: string };
const SECTIONS: { title: string; fields: Field[] }[] = [
  { title: "Site identity", fields: [
    { key: "seo.site_name", label: "Site Name" }, { key: "seo.site_tagline", label: "Tagline" },
    { key: "seo.default_meta_description", label: "Default Meta Description", multiline: true, hint: "Used when a page has no description of its own. Keep under 160 characters." },
    { key: "seo.og_default_image", label: "Default OG Image URL", type: "url" }, { key: "seo.twitter_handle", label: "Twitter Handle", hint: "e.g. @nutropact" },
  ] },
  { title: "Verification", fields: [{ key: "seo.google_verification", label: "Google Search Console code" }, { key: "seo.bing_verification", label: "Bing Webmaster code" }] },
  { title: "Company info", fields: [
    { key: "general.company_name", label: "Company Name" }, { key: "general.company_email", label: "Email", type: "email" }, { key: "general.company_phone", label: "Phone", type: "tel" },
    { key: "general.company_address", label: "Address", multiline: true }, { key: "general.storefront_url", label: "Storefront URL", type: "url", hint: "Public origin used in the sitemap, canonical URLs and structured data." },
  ] },
];

type Status = "saving" | "saved" | "error";
const DEBOUNCE_MS = 500;

export function SeoSettingsView() {
  const { addToast } = useToast();
  const { data, error, isLoading } = useSWR("seo-settings", () => unwrap(getSeoSettings()), { revalidateOnFocus: false });
  const [form, setForm] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => { if (data) setForm(data); }, [data]);
  useEffect(() => () => { Object.values(timers.current).forEach(clearTimeout); }, []);

  const persist = useCallback(async (key: string, value: string) => {
    setStatus((s) => ({ ...s, [key]: "saving" }));
    const r = await updateSeoSettings({ [key]: value });
    if (r.error) {
      setStatus((s) => ({ ...s, [key]: "error" }));
      setErrors((e) => ({ ...e, [key]: r.error.message }));
      addToast(r.error.message, "error");
      return;
    }
    setErrors((e) => { const { [key]: _drop, ...rest } = e; return rest; });
    setStatus((s) => ({ ...s, [key]: "saved" }));
  }, [addToast]);

  const onChange = (key: string, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    clearTimeout(timers.current[key]);
    setStatus((s) => { const { [key]: _drop, ...rest } = s; return rest; });
    timers.current[key] = setTimeout(() => void persist(key, value), DEBOUNCE_MS); // live save, 500ms after the last keystroke
  };

  const base = (form["general.storefront_url"] || "").replace(/\/$/, "");
  const copy = async (label: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(label); addToast(`${label} copied`, "success"); setTimeout(() => setCopied(null), 1500); }
    catch { addToast("Could not copy — select the URL manually", "error"); }
  };

  const checks: { label: string; state: "ok" | "warn" | "none"; note?: string }[] = [
    { label: "Sitemap configured", state: base ? "ok" : "warn", note: base ? `${base}/sitemap.xml` : "Set the Storefront URL" },
    { label: "robots.txt present", state: "ok" },
    { label: "Organization schema active", state: "ok" },
    { label: "Default meta description", state: form["seo.default_meta_description"] ? "ok" : "warn", note: form["seo.default_meta_description"] ? undefined : "not set" },
    { label: "OG image", state: form["seo.og_default_image"] ? "ok" : "warn", note: form["seo.og_default_image"] ? undefined : "not set" },
    { label: "Google verification", state: form["seo.google_verification"] ? "ok" : "none", note: form["seo.google_verification"] ? undefined : "not set" },
  ];

  if (isLoading) return <><PageHeader title="SEO" /><Skeleton className="h-96 w-full" /></>;
  if (error || !data) return <><PageHeader title="SEO" /><p role="alert" className="text-error">{(error as Error | undefined)?.message ?? "Could not load SEO settings"}</p></>;

  return (
    <>
      <PageHeader title="SEO" subtitle="Search, answer-engine and AI visibility. Changes save automatically." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {SECTIONS.map((s) => (
            <section key={s.title} className="card space-y-4 p-5" aria-label={s.title}>
              <h2 className="font-bold text-secondary">{s.title}</h2>
              {s.fields.map((f) => {
                const st = status[f.key];
                const hint = errors[f.key] ? undefined : st === "saving" ? "Saving…" : st === "saved" ? "Saved ✓" : f.hint;
                const common = { label: f.label, value: form[f.key] ?? "", hint, error: errors[f.key], onChange: (e: { target: { value: string } }) => onChange(f.key, e.target.value), maxLength: 500 };
                return f.multiline ? <Textarea key={f.key} rows={3} {...common} /> : <Input key={f.key} type={f.type ?? "text"} {...common} />;
              })}
            </section>
          ))}
        </div>

        <div className="space-y-6">
          <section className="card space-y-3 p-5" aria-label="Quick links">
            <h2 className="font-bold text-secondary">Quick links</h2>
            <Button variant="outline" className="w-full" disabled={!base} onClick={() => copy("Sitemap URL", `${base}/sitemap.xml`)}>{copied === "Sitemap URL" ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} Copy sitemap URL</Button>
            <Button variant="outline" className="w-full" disabled={!base} onClick={() => copy("llms.txt URL", `${base}/llms.txt`)}>{copied === "llms.txt URL" ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} Copy llms.txt URL</Button>
          </section>
          <section className="card p-5" aria-label="SEO health">
            <h2 className="mb-3 font-bold text-secondary">SEO health</h2>
            <ul className="space-y-2 text-sm">
              {checks.map((c) => (
                <li key={c.label} className="flex items-start gap-2">
                  {c.state === "ok" ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600" aria-label="OK" /> : c.state === "warn" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-label="Warning" /> : <Minus className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" aria-label="Not set" />}
                  <span><span className="font-medium text-secondary">{c.label}</span>{c.note && <span className="block break-all text-xs text-zinc-500">{c.note}</span>}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}
