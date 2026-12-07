"use client";

import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { csvImport, csvPreview, downloadCsvTemplate, type CsvImportResult, type CsvPreview } from "@/lib/api/testimonials";

export function CsvImportModal({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const { addToast } = useToast();
  const [tab, setTab] = useState("file");
  const [text, setText] = useState("");
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [busy, setBusy] = useState<"parse" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const reset = () => { setText(""); setPreview(null); setResult(null); setError(null); };
  const parse = async (csv: string) => {
    setBusy("parse"); setError(null); setResult(null);
    const r = await csvPreview(csv);
    setBusy(null);
    if (r.error) { setError(r.error.message); setPreview(null); return; }
    setPreview(r.data);
  };
  const readFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 1_000_000) { setError("File is too large (max 1 MB)"); return; }
    const t = await f.text(); setText(t); await parse(t);
  };
  const doImport = async () => {
    setBusy("import"); setError(null);
    const r = await csvImport(text);
    setBusy(null);
    if (r.error) { setError(r.error.message); return; }
    setResult(r.data); setPreview(null); onDone();
    addToast(`Imported ${r.data.imported} testimonial${r.data.imported === 1 ? "" : "s"} as Pending`, "success");
  };
  const template = async () => { const e = await downloadCsvTemplate(); if (e) addToast(e, "error"); };

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }} title="Import testimonials from CSV" className="max-w-3xl"
      description="Rows are always imported as Pending — nothing is published until you approve it.">
      <div className="space-y-4 text-sm">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList><TabsTrigger value="file">Upload file</TabsTrigger><TabsTrigger value="paste">Paste CSV</TabsTrigger></TabsList>
          <TabsContent value="file">
            <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); void readFile(e.dataTransfer.files[0]); }}
              className={`mt-3 flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-center ${drag ? "border-primary bg-primary/5" : "border-zinc-300"}`}>
              <Upload className="h-6 w-6 text-zinc-400" aria-hidden />
              <p className="text-zinc-600">Drag and drop a .csv file here, or</p>
              <Button variant="outline" size="sm" onClick={() => file.current?.click()}>Choose file</Button>
              <input ref={file} type="file" accept=".csv,text/csv" className="sr-only" aria-label="CSV file" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} />
              <button type="button" onClick={() => void template()} className="text-xs font-semibold text-primary hover:underline">Download Template</button>
            </div>
          </TabsContent>
          <TabsContent value="paste">
            <div className="mt-3 space-y-2">
              <Textarea label="CSV text" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="name,rating,text,date,location,avatar_url,video_url,image_url_1,image_url_2,product_name,handle" className="font-mono text-xs" />
              <div className="flex items-center justify-between"><button type="button" onClick={() => void template()} className="text-xs font-semibold text-primary hover:underline">Download Template</button><Button size="sm" disabled={!text.trim()} loading={busy === "parse"} onClick={() => void parse(text)}>Parse</Button></div>
            </div>
          </TabsContent>
        </Tabs>
        {busy === "parse" && <div className="h-24 animate-pulse rounded-lg bg-zinc-100" aria-label="Parsing" />}
        {error && <p role="alert" className="rounded-lg bg-error/10 p-3 text-red-700">{error}</p>}
        {preview && (
          <div className="space-y-3">
            <p className="text-zinc-600"><b>{preview.valid}</b> valid of {preview.total} rows{preview.rows.length < preview.valid ? ` — showing the first ${preview.rows.length}` : ""}.</p>
            <div className="overflow-x-auto rounded-lg border border-zinc-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50 text-zinc-500"><tr><th className="p-2">Name</th><th className="p-2">Rating</th><th className="p-2">Type</th><th className="p-2">Text</th><th className="p-2">Video</th><th className="p-2">Images</th></tr></thead>
                <tbody>{preview.rows.map((r) => (
                  <tr key={r.row} className="border-t border-zinc-100"><td className="p-2 font-medium">{r.name}</td><td className="p-2">{"★".repeat(r.rating)}</td><td className="p-2">{r.type}</td><td className="max-w-[14rem] truncate p-2 text-zinc-600">{r.text || "—"}</td><td className="p-2">{r.hasVideo ? "Yes" : "—"}</td><td className="p-2">{r.hasImages ? "Yes" : "—"}</td></tr>
                ))}</tbody>
              </table>
            </div>
            {preview.errors.length > 0 && (
              <ul className="space-y-1 rounded-lg bg-error/5 p-3 text-xs text-red-700" aria-label="Row errors">{preview.errors.map((e) => <li key={e.row}>Row {e.row}: {e.reason}</li>)}</ul>
            )}
            <div className="flex justify-end"><Button disabled={preview.valid === 0} loading={busy === "import"} onClick={() => void doImport()}>Import {preview.valid} valid rows</Button></div>
          </div>
        )}
        {result && (
          <div className="rounded-lg bg-success/10 p-3 text-green-800" role="status">
            <p className="font-semibold">Imported {result.imported} · Skipped {result.skipped}</p>
            {result.errors.length > 0 && <ul className="mt-1 text-xs text-red-700">{result.errors.map((e) => <li key={e.row}>Row {e.row}: {e.reason}</li>)}</ul>}
          </div>
        )}
      </div>
    </Modal>
  );
}
