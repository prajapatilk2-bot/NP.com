"use client";

import { ExternalLink, Flag, PackageCheck, Shuffle } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { formatDate, formatINR } from "@/lib/format";
import { flagManual, getVerificationQueue, overrideCourier, verifyShipment, type Shipment } from "@/lib/api/shipping";
import { CardsSkeleton, customerOf, useRun } from "./common";

export function VerificationQueue() {
  const { data, isLoading, error, mutate } = useSWR("shipping-verification", () => unwrap(getVerificationQueue()), { refreshInterval: 20_000 });
  const { run, busy } = useRun(() => mutate());
  const [ov, setOv] = useState<Shipment | null>(null);
  const [code, setCode] = useState(""); const [name, setName] = useState("");

  return (
    <div className="space-y-4">
      <PageHeader title="Shipment verification" subtitle="Check the label and packing, then approve before the parcel leaves the warehouse." />
      {error && <p role="alert" className="rounded-lg bg-error/10 p-3 text-sm text-error">{(error as Error).message}</p>}
      {isLoading ? <CardsSkeleton /> : !data?.length ? <EmptyState icon={PackageCheck} heading="Nothing waiting for verification" subtext="New shipments appear here after the automation books a courier." /> : (
        <div className="space-y-3">
          {data.map((s) => (
            <article key={s.id} className="card space-y-3 p-4">
              <header className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="font-display text-lg font-bold">{s.order.orderNumber}</p><p className="text-sm text-zinc-500">{customerOf(s.order)} · {formatINR(s.order.totalAmount)} · {s.order.paymentMethod.replace("_", " ")}</p></div>
                <div className="flex gap-2">{s.needsManualPackaging && <StatusBadge status="PENDING" label="Needs manual packaging" />}{!s.awb && <StatusBadge status="FAILED" label="No AWB yet" />}</div>
              </header>
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <div><dt className="inline text-zinc-500">Items: </dt><dd className="inline">{s.order.items.reduce((n, i) => n + i.quantity, 0)} — {s.order.items.map((i) => `${i.name} ×${i.quantity}`).join(", ")}</dd></div>
                <div><dt className="inline text-zinc-500">Courier: </dt><dd className="inline">{s.courierName ?? "—"}</dd></div>
                <div><dt className="inline text-zinc-500">AWB: </dt><dd className="inline font-mono">{s.awb ?? "—"}</dd></div>
                <div><dt className="inline text-zinc-500">Estimated delivery: </dt><dd className="inline">{s.estimatedDeliveryDate ? formatDate(s.estimatedDeliveryDate) : "—"}</dd></div>
                <div><dt className="inline text-zinc-500">Packaging: </dt><dd className="inline">{s.packaging?.name ?? "—"}{s.totalWeightGrams ? ` · ${s.totalWeightGrams} g` : ""}</dd></div>
              </dl>
              {s.providerResponse?.error && <p role="alert" className="rounded-lg bg-error/10 p-2 text-xs text-error">Courier error: {s.providerResponse.error}</p>}
              <footer className="flex flex-wrap items-center gap-2">
                {s.labelUrl && <Button asChild variant="outline" size="sm"><a href={s.labelUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" aria-hidden />Label</a></Button>}
                {s.invoiceUrl && <Button asChild variant="outline" size="sm"><a href={s.invoiceUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" aria-hidden />Invoice</a></Button>}
                <RequireRole role={WRITE_ROLES}>
                  <span className="flex-1" />
                  <Button variant="ghost" size="sm" disabled={!!busy || s.needsManualPackaging} loading={busy === `f${s.id}`} onClick={() => run(`f${s.id}`, () => flagManual(s.id), "Flagged for manual packaging")}><Flag className="h-4 w-4" aria-hidden />Flag for Manual</Button>
                  <Button variant="outline" size="sm" disabled={!!busy} onClick={() => { setOv(s); setCode(s.courierCode ?? ""); setName(s.courierName ?? ""); }}><Shuffle className="h-4 w-4" aria-hidden />Override Courier</Button>
                  <Button size="sm" disabled={!!busy || !s.awb} loading={busy === `v${s.id}`} onClick={() => run(`v${s.id}`, () => verifyShipment(s.id), `${s.order.orderNumber} verified`)}>Verify &amp; Approve</Button>
                </RequireRole>
              </footer>
            </article>
          ))}
        </div>
      )}
      <Modal open={!!ov} onOpenChange={(o) => !o && setOv(null)} title="Override courier" description="Cancels the current booking (if any) and books again with this courier code from the same provider.">
        <div className="space-y-3">
          <Input label="Courier code" value={code} onChange={(e) => setCode(e.target.value)} hint="The provider's own code, e.g. Shiprocket courier_company_id" />
          <Input label="Courier name" value={name} onChange={(e) => setName(e.target.value)} />
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setOv(null)}>Cancel</Button>
            <Button loading={busy === "ov"} disabled={busy === "ov" || !code.trim() || !name.trim()} onClick={async () => { if (ov && (await run("ov", () => overrideCourier(ov.id, { courierCode: code.trim(), courierName: name.trim() }), "Courier changed — rebooking in the background"))) setOv(null); }}>Apply</Button></div>
        </div>
      </Modal>
    </div>
  );
}
