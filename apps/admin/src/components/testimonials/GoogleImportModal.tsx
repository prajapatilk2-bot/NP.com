"use client";

import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/context/ToastContext";
import { getSettings } from "@/lib/api/settings";
import { googleImport, googlePreview, type GooglePreview } from "@/lib/api/testimonials";
import { formatDate } from "@/lib/format";
import { unwrap } from "@/lib/api/client";
import Link from "next/link";

export function GoogleImportModal({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const { addToast } = useToast();
  const settings = useSWR(open ? "settings" : null, () => unwrap(getSettings()), { revalidateOnFocus: false });
  const [busy, setBusy] = useState<"preview" | "import" | null>(null);
  const [preview, setPreview] = useState<GooglePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const configured = !!settings.data && !!settings.data["integration.google_places_api_key"] && !!settings.data["integration.google_place_id"];

  const doPreview = async () => {
    setBusy("preview"); setError(null);
    const r = await googlePreview();
    setBusy(null);
    if (r.error) { setError(r.error.message); setPreview(null); return; }
    setPreview(r.data);
  };
  const doImport = async () => {
    setBusy("import"); setError(null);
    const r = await googleImport();
    setBusy(null);
    if (r.error) { setError(r.error.message); return; }
    addToast(`Imported ${r.data.imported} review${r.data.imported === 1 ? "" : "s"} as Pending${r.data.skipped ? ` · skipped ${r.data.skipped}` : ""}`, "success");
    setPreview(null); onDone(); onOpenChange(false);
  };

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) { setPreview(null); setError(null); } onOpenChange(o); }} title="Import Google reviews" className="max-w-2xl"
      description="Pulls the reviews Google exposes for your business listing. Imported reviews always start as Pending.">
      <div className="space-y-4 text-sm">
        {settings.isLoading ? <Skeleton className="h-6 w-48" /> : configured
          ? <p className="font-semibold text-green-700">✓ Configured</p>
          : <p className="font-semibold text-red-700">✗ Not configured — add the Places API key and Place ID in <Link href="/integrations" className="underline">Integrations → Google Places</Link>.</p>}
        <div className="rounded-lg bg-zinc-50 p-3 text-zinc-600">
          <p className="font-semibold text-secondary">How to find your Place ID</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5">
            <li>Go to maps.google.com</li><li>Search for NutroPact</li><li>Click your business listing</li>
            <li>The URL contains your Place ID (starts with “ChIJ…”)</li>
          </ol>
        </div>
        {error && <p role="alert" className="rounded-lg bg-error/10 p-3 text-red-700">{error}</p>}
        {preview && (
          <div className="overflow-x-auto rounded-lg border border-zinc-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 text-zinc-500"><tr><th className="p-2">Reviewer</th><th className="p-2">Rating</th><th className="p-2">Text</th><th className="p-2">Date</th><th className="p-2">Result</th></tr></thead>
              <tbody>
                {preview.rows.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-zinc-400">Google returned no reviews for this place.</td></tr>}
                {preview.rows.map((r, i) => (
                  <tr key={i} className="border-t border-zinc-100">
                    <td className="p-2 font-medium">{r.reviewer}</td><td className="p-2">{"★".repeat(r.rating)}</td>
                    <td className="max-w-[16rem] truncate p-2 text-zinc-600">{r.text || "—"}</td><td className="p-2">{r.date ? formatDate(r.date) : "—"}</td>
                    <td className="p-2">{r.willImport ? <span className="font-semibold text-green-700">Will import</span> : <span className="text-zinc-400">Skip: {r.reason}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-zinc-500">Note: Google Places API returns up to 5 most relevant reviews. For more, export from Google Business Profile dashboard and use CSV import.</p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button variant="outline" disabled={!configured || busy === "import"} loading={busy === "preview"} onClick={() => void doPreview()}>Preview Reviews</Button>
          <Button disabled={!configured || !preview || preview.wouldImport === 0 || busy === "preview"} loading={busy === "import"} onClick={() => void doImport()}>Import {preview ? preview.wouldImport : ""} Reviews</Button>
        </div>
      </div>
    </Modal>
  );
}
