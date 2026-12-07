"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/FormField";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { getSettings, updateSettings } from "@/lib/api/settings";
import { googleTest } from "@/lib/api/testimonials";

const KEY = "integration.google_places_api_key", PLACE = "integration.google_place_id";

/** Google Places credentials for the testimonials importer. The API key is write-only (masked in every response). */
export function GooglePlacesCard() {
  const { addToast } = useToast();
  const settings = useSWR("settings", () => unwrap(getSettings()), { revalidateOnFocus: false });
  const [key, setKey] = useState(""), [place, setPlace] = useState("");
  const [saving, setSaving] = useState(false), [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (settings.data) { setKey(settings.data[KEY] ?? ""); setPlace(settings.data[PLACE] ?? ""); } }, [settings.data]);

  const save = async () => {
    const d = settings.data; if (!d) return;
    const values: Record<string, string> = {};
    if (key !== (d[KEY] ?? "")) values[KEY] = key.trim();
    if (place !== (d[PLACE] ?? "")) values[PLACE] = place.trim();
    if (!Object.keys(values).length) { addToast("Nothing to save", "info"); return; }
    setSaving(true);
    const r = await updateSettings(values);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    addToast("Google Places settings saved", "success");
    await settings.mutate(r.data, { revalidate: false });
  };
  const test = async () => {
    setTesting(true); setResult(null);
    const r = await googleTest();
    setTesting(false);
    setResult(r.error ? { ok: false, text: r.error.message } : { ok: true, text: `${r.data.name ?? "Place"} · ★ ${r.data.rating ?? "—"} · ${r.data.totalRatings ?? 0} ratings` });
  };

  return (
    <div className="card flex flex-col p-5" data-testid="google-places-card">
      <h2 className="font-display text-lg font-bold text-secondary">Google Places</h2>
      <p className="text-sm text-zinc-500">Imports Google reviews as testimonials (up to 5 per import — a Google API limit).</p>
      <div className="mt-4 space-y-3">
        <Input label="Places API key" type="password" autoComplete="off" value={key} placeholder="Not set" onChange={(e) => setKey(e.target.value)} hint="Stored encrypted. Only the last 4 characters are ever shown." />
        <Input label="Place ID" value={place} placeholder="ChIJ…" onChange={(e) => setPlace(e.target.value)} hint="maps.google.com → search your business → the listing URL contains the Place ID (starts with ChIJ)." />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" loading={saving} disabled={!settings.data} onClick={() => void save()}>Save</Button>
        <Button size="sm" variant="outline" loading={testing} onClick={() => void test()}>Test Connection</Button>
        <a href="https://developers.google.com/maps/documentation/places/web-service/place-id" target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-primary hover:underline">Find your Place ID ↗</a>
      </div>
      {result && <p role="status" className={`mt-3 rounded-lg p-2 text-sm ${result.ok ? "bg-success/10 text-green-800" : "bg-error/10 text-red-700"}`}>{result.ok ? "✓ " : "✗ "}{result.text}</p>}
    </div>
  );
}
