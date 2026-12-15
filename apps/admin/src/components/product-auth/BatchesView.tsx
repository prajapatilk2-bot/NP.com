"use client";

import { useState, useCallback } from "react";
import useSWR from "swr";
import { ShieldCheck, Package, CheckCircle, AlertTriangle, Download } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  generateAuthBatch,
  expireAuthBatch,
  getAuthStats,
  getAuthScanLogs,
  listAuthBatches,
  type GenerateBatchPayload,
  type BatchResult,
} from "@/lib/api/product-auth";

type Tab = "batches" | "logs";

function csvDownload(codes: string[], batchName: string) {
  const rows = ["Code", ...codes].join("\n");
  const blob = new Blob([rows], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `auth-codes-${batchName.toLowerCase().replace(/\s+/g, "-")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function BatchesView() {
  const [tab, setTab] = useState<Tab>("batches");
  const [showModal, setShowModal] = useState(false);
  const [pendingResult, setPendingResult] = useState<BatchResult | null>(null);

  const { data: stats, isLoading: statsLoading } = useSWR("auth-stats", getAuthStats, { refreshInterval: 30_000 });
  const { data: batches, isLoading: batchesLoading, mutate: mutateBatches } = useSWR("auth-batches", () => listAuthBatches(1, 50), { refreshInterval: 30_000 });
  const { data: logs, isLoading: logsLoading } = useSWR(tab === "logs" ? "auth-logs" : null, () => getAuthScanLogs(1, 50), { refreshInterval: 10_000 });

  const handleExpire = useCallback(async (id: string) => {
    if (!confirm("Expire this batch? All unverified codes will stop working.")) return;
    await expireAuthBatch(id).catch(console.error);
    void mutateBatches();
  }, [mutateBatches]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Product Authentication"
        actions={
          <button
            onClick={() => setShowModal(true)}
            className="btn-primary text-sm"
          >
            + New Batch
          </button>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {statsLoading ? Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />) : (
          <>
            <StatCard icon={Package} label="Total Batches" value={stats?.totalBatches ?? 0} />
            <StatCard icon={ShieldCheck} label="Active Batches" value={stats?.activeBatches ?? 0} />
            <StatCard icon={Package} label="Total Codes" value={stats?.totalCodes ?? 0} />
            <StatCard icon={CheckCircle} label="Verified" value={stats?.verifiedCodes ?? 0} />
            <StatCard icon={AlertTriangle} label="Flagged" value={stats?.flaggedCodes ?? 0} />
          </>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b">
        {(["batches", "logs"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`pb-2 px-1 text-sm font-medium capitalize border-b-2 -mb-px transition-colors ${
              tab === t ? "border-primary text-primary" : "border-transparent text-zinc-500 hover:text-zinc-800"
            }`}
          >
            {t === "batches" ? "Batches" : "Scan Logs"}
          </button>
        ))}
      </div>

      {tab === "batches" && (
        <div className="card overflow-hidden">
          {batchesLoading ? (
            <div className="p-6 space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : !batches?.data.length ? (
            <p className="p-6 text-center text-sm text-zinc-500">No batches yet. Create the first one.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-left">
                <tr>
                  {["Name", "SKU", "Codes", "Verified", "Flagged", "Expires", "Status", ""].map((h) => (
                    <th key={h} className="px-4 py-3 text-xs font-semibold text-zinc-500 uppercase tracking-wide">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {batches.data.map((b) => (
                  <tr key={b.id} className="border-t hover:bg-zinc-50">
                    <td className="px-4 py-3 font-medium">{b.name}</td>
                    <td className="px-4 py-3 text-zinc-500">{b.skuId ?? "—"}</td>
                    <td className="px-4 py-3">{b.codeCount}</td>
                    <td className="px-4 py-3 text-green-700">{b.verifiedCount}</td>
                    <td className="px-4 py-3 text-red-600">{b.flaggedCount}</td>
                    <td className="px-4 py-3 text-zinc-500">{new Date(b.expiresAt).toLocaleDateString()}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                        b.status === "ACTIVE" ? "bg-green-100 text-green-700" : "bg-zinc-100 text-zinc-500"
                      }`}>
                        {b.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {b.status === "ACTIVE" && (
                        <button
                          onClick={() => handleExpire(b.id)}
                          className="text-xs text-red-500 hover:underline"
                        >
                          Expire
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "logs" && (
        <div className="card overflow-hidden">
          {logsLoading ? (
            <div className="p-6 space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div>
          ) : !logs?.data.length ? (
            <p className="p-6 text-center text-sm text-zinc-500">No scan logs yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-left">
                <tr>
                  {["Time", "IP", "Country", "Result"].map((h) => (
                    <th key={h} className="px-4 py-3 text-xs font-semibold text-zinc-500 uppercase tracking-wide">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logs.data.map((l) => (
                  <tr key={l.id} className="border-t hover:bg-zinc-50">
                    <td className="px-4 py-3 text-zinc-500">{new Date(l.scannedAt).toLocaleString()}</td>
                    <td className="px-4 py-3 font-mono text-xs">{l.ip ?? "—"}</td>
                    <td className="px-4 py-3">{l.country ?? "—"}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                        l.result === "AUTHENTIC" ? "bg-green-100 text-green-700" :
                        l.result === "SUSPICIOUS" ? "bg-red-100 text-red-700" :
                        "bg-zinc-100 text-zinc-600"
                      }`}>
                        {l.result}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {showModal && (
        <NewBatchModal
          onClose={() => setShowModal(false)}
          onSuccess={(result) => {
            setPendingResult(result);
            setShowModal(false);
            void mutateBatches();
          }}
        />
      )}

      {pendingResult && (
        <CodesModal
          result={pendingResult}
          onClose={() => setPendingResult(null)}
        />
      )}
    </div>
  );
}

function NewBatchModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: (r: BatchResult) => void }) {
  const [form, setForm] = useState<GenerateBatchPayload>({
    name: "",
    productionDate: new Date().toISOString().slice(0, 10),
    codeCount: 100,
    shelfLifeDays: 730,
    bufferDays: 90,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const result = await generateAuthBatch(form);
      onSuccess(result);
    } catch (err) {
      setError((err as Error).message ?? "Failed to generate batch");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="mb-4 font-display text-lg font-bold">New Authentication Batch</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <label className="block">
            <span className="text-xs font-medium text-zinc-600">Batch Name</span>
            <input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-zinc-600">SKU (optional)</span>
            <input className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" value={form.skuId ?? ""} onChange={(e) => setForm((f) => ({ ...f, skuId: e.target.value || undefined }))} />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-zinc-600">Production Date</span>
            <input type="date" className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" value={form.productionDate} onChange={(e) => setForm((f) => ({ ...f, productionDate: e.target.value }))} required />
          </label>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-zinc-600">Code Count</span>
              <input type="number" min={1} max={10000} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" value={form.codeCount} onChange={(e) => setForm((f) => ({ ...f, codeCount: +e.target.value }))} required />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-zinc-600">Shelf Life (days)</span>
              <input type="number" min={1} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" value={form.shelfLifeDays ?? 730} onChange={(e) => setForm((f) => ({ ...f, shelfLifeDays: +e.target.value }))} />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-zinc-600">Buffer (days)</span>
              <input type="number" min={0} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" value={form.bufferDays ?? 90} onChange={(e) => setForm((f) => ({ ...f, bufferDays: +e.target.value }))} />
            </label>
          </div>
          {error && <p className="rounded bg-red-50 p-2 text-xs text-red-700">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} className="flex-1 rounded-lg border py-2 text-sm">Cancel</button>
            <button type="submit" disabled={loading} className="btn-primary flex-1 text-sm">{loading ? "Generating…" : "Generate Batch"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CodesModal({ result, onClose }: { result: BatchResult; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="mb-1 font-display text-lg font-bold">Batch Created</h2>
        <p className="mb-4 text-sm text-zinc-500">
          {result.codes.length} codes generated. Download them now — they cannot be retrieved again.
        </p>
        <div className="mb-4 max-h-48 overflow-y-auto rounded-lg bg-zinc-50 p-3 font-mono text-xs space-y-1">
          {result.codes.slice(0, 10).map((c) => <div key={c}>{c}</div>)}
          {result.codes.length > 10 && <div className="text-zinc-400">…and {result.codes.length - 10} more</div>}
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => csvDownload(result.codes, result.batch.name)}
            className="btn-primary flex flex-1 items-center justify-center gap-2 text-sm"
          >
            <Download className="h-4 w-4" /> Download CSV
          </button>
          <button onClick={onClose} className="flex-1 rounded-lg border py-2 text-sm">Close</button>
        </div>
      </div>
    </div>
  );
}
