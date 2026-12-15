"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/FormField";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { getSettings, updateSettings } from "@/lib/api/settings";
import { cn } from "@/lib/cn";

const CLOUD = "integration.cloudinary_cloud_name";
const KEY = "integration.cloudinary_api_key";
const SECRET = "integration.cloudinary_api_secret";

const isMasked = (v: string | undefined) => !!v && v.startsWith("••");

/** Cloudinary credentials for media uploads. API key and secret are write-only (masked). */
export function CloudinaryCard() {
  const { addToast } = useToast();
  const settings = useSWR("settings", () => unwrap(getSettings()), { revalidateOnFocus: false });
  const [cloud, setCloud] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [testState, setTestState] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (settings.data) {
      setCloud(settings.data[CLOUD] ?? "");
      setApiKey(settings.data[KEY] ?? "");
      setApiSecret(settings.data[SECRET] ?? "");
    }
  }, [settings.data]);

  const configured = !!(settings.data && (settings.data[CLOUD] || settings.data[KEY]));

  const save = async () => {
    const d = settings.data;
    if (!d) return;
    const values: Record<string, string> = {};
    if (cloud !== (d[CLOUD] ?? "")) values[CLOUD] = cloud.trim();
    if (apiKey !== (d[KEY] ?? "")) values[KEY] = apiKey.trim();
    if (apiSecret !== (d[SECRET] ?? "")) values[SECRET] = apiSecret.trim();
    if (!Object.keys(values).length) { addToast("Nothing to save", "info"); return; }
    setSaving(true);
    const r = await updateSettings(values);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast("Cloudinary settings saved", "success");
    await settings.mutate(r.data, { revalidate: false });
    setCloud(r.data[CLOUD] ?? "");
    setApiKey(r.data[KEY] ?? "");
    setApiSecret(r.data[SECRET] ?? "");
  };

  const test = async () => {
    setTesting(true); setTestState(null);
    const { apiFetch } = await import("@/lib/api/client");
    const r = await apiFetch<{ ok: boolean; usage?: { credits: { used: number; limit: number } } }>("/admin/uploads/cloudinary/test", { method: "POST" });
    setTesting(false);
    if (r.error) { setTestState({ ok: false, text: r.error.message }); return; }
    const usage = r.data.usage?.credits;
    setTestState({ ok: true, text: usage ? `Connected · ${usage.used} / ${usage.limit} credits used` : "Connected" });
  };

  return (
    <div className="card flex flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold text-secondary">Cloudinary</h2>
          <p className="text-sm text-zinc-500">Media uploads — images, videos and transformations.</p>
        </div>
        <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", configured ? "bg-success/10 text-green-700" : "bg-zinc-100 text-zinc-600")}>
          {configured ? "Connected" : "Not configured"}
        </span>
      </div>
      <div className="mt-4 space-y-3">
        <Input label="Cloud name" value={cloud} placeholder="mycloud" autoComplete="off"
          onChange={(e) => setCloud(e.target.value)} hint="Your Cloudinary cloud name (public)." />
        <Input label="API key" type={isMasked(apiKey) ? "text" : "password"} value={apiKey} placeholder="Not set" autoComplete="off"
          onFocus={() => { if (isMasked(apiKey)) setApiKey(""); }}
          onBlur={() => { if (apiKey === "" && isMasked(settings.data?.[KEY])) setApiKey(settings.data![KEY] as string); }}
          onChange={(e) => setApiKey(e.target.value)} hint="Stored encrypted. Enter a new value to update." />
        <Input label="API secret" type={isMasked(apiSecret) ? "text" : "password"} value={apiSecret} placeholder="Not set" autoComplete="off"
          onFocus={() => { if (isMasked(apiSecret)) setApiSecret(""); }}
          onBlur={() => { if (apiSecret === "" && isMasked(settings.data?.[SECRET])) setApiSecret(settings.data![SECRET] as string); }}
          onChange={(e) => setApiSecret(e.target.value)} hint="Stored encrypted. Enter a new value to update." />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" loading={saving} disabled={!settings.data} onClick={() => void save()}>Save</Button>
        <Button size="sm" variant="outline" loading={testing} disabled={saving || !configured} onClick={() => void test()}>Test connection</Button>
      </div>
      {!configured && !settings.isLoading && (
        <p className="mt-2 text-xs text-zinc-500">Falls back to CLOUDINARY_* environment variables when not configured here.</p>
      )}
      {testState && (
        <p role="status" className={`mt-3 rounded-lg p-2 text-sm ${testState.ok ? "bg-success/10 text-green-800" : "bg-error/10 text-red-700"}`}>
          {testState.ok ? "✓ " : "✗ "}{testState.text}
        </p>
      )}
    </div>
  );
}
