"use client";

import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input, Select, Textarea } from "@/components/ui/FormField";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { ADMIN_ROLES, WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { returnWalletPaid } from "@/lib/api/wallet";
import { addOrderNote, getOrder, refundOrder, updateFulfillment, updateOrderStatus } from "@/lib/api/orders";
import { formatDateTime, formatINR, fullName, statusLabel, toNumber } from "@/lib/format";
import { FULFILLMENT_STATUSES, ORDER_TRANSITIONS, type Address, type FulfillmentStatus, type OrderDetail, type OrderStatus } from "@/types/api";

const AddressCard = ({ title, a }: { title: string; a: Address }) => (
  <div className="card p-4 text-sm"><h3 className="mb-1 font-semibold text-secondary">{title}</h3>
    <p>{a.firstName} {a.lastName}</p><p>{a.addressLine1}{a.addressLine2 ? `, ${a.addressLine2}` : ""}</p><p>{a.city}, {a.state} {a.pincode}</p><p>{a.phone}</p></div>
);

function WalletReturnModal({ order, onClose, onDone }: { order: OrderDetail; onClose: () => void; onDone: () => void }) {
  const { addToast } = useToast();
  const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Return wallet money" description={`${order.orderNumber} — gives back what was paid with NutroPact Cash (${formatINR(order.walletPaise / 100)}) that hasn't been returned yet. Cash comes back as cash, promo as promo.`}>
      <div className="space-y-3">
        <Textarea label="Reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        <div className="flex justify-end gap-3"><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || reason.trim().length < 3} onClick={async () => { setBusy(true); const r = await returnWalletPaid(order.id, reason.trim()); setBusy(false); if (r.error) { addToast(r.error.message, "error"); return; } addToast("Returned to NutroPact Cash", "success"); onDone(); }}>Return to wallet</Button></div>
      </div>
    </Modal>
  );
}

function RefundModal({ order, onClose, onDone }: { order: OrderDetail; onClose: () => void; onDone: () => void }) {
  const { addToast } = useToast();
  const refunded = order.refunds.filter((r) => r.status !== "FAILED").reduce((s, r) => s + toNumber(r.amount), 0);
  // NutroPact Cash paid on this order comes back through "Return wallet money", not the gateway: only the online part is refundable here.
  const online = toNumber(order.totalAmount) - order.walletPaise / 100;
  const max = Math.max(0, Math.round((online - refunded) * 100) / 100);
  const [destination, setDestination] = useState<"ORIGINAL" | "WALLET">("ORIGINAL");
  const [amount, setAmount] = useState(String(max));
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const n = Number(amount);
  const valid = Number.isFinite(n) && n >= 1 && n <= max && reason.trim().length > 0;
  return (
    <>
      <Modal open={!confirm} onOpenChange={(o) => !o && onClose()} title="Issue refund" description={`${order.orderNumber} — refundable: ${formatINR(max)}`}>
        <div className="space-y-3">
          <Input label="Amount (₹)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={amount && !(n >= 1 && n <= max) ? `Enter between ₹1 and ${formatINR(max)}` : undefined} />
          {order.customer && <Select label="Refund to" value={destination} onChange={(e) => setDestination(e.target.value as "ORIGINAL" | "WALLET")}><option value="ORIGINAL">Original payment source</option><option value="WALLET">NutroPact Cash (instant)</option></Select>}
          <Textarea label="Reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          <div className="flex justify-end gap-3 pt-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="danger" disabled={!valid} onClick={() => setConfirm(true)}>Review refund</Button></div>
        </div>
      </Modal>
      <ConfirmDialog open={confirm} onOpenChange={(o) => { if (!o) setConfirm(false); }} destructive title="Refund this payment?" confirmLabel={`Refund ${formatINR(n)}`} description={destination === "WALLET" ? "The amount is added to the customer's NutroPact Cash straight away. This can't be undone." : "The money is returned to the customer through the payment gateway. This can't be undone."}
        onConfirm={async () => { const r = await refundOrder(order.id, n, reason.trim(), destination); if (r.error) { addToast(r.error.message, "error"); return; } addToast("Refund initiated", "success"); onDone(); }} />
    </>
  );
}

export function OrderDetailView({ id }: { id: string }) {
  const { addToast } = useToast();
  const { data: order, error, isLoading, mutate } = useSWR(["order", id], () => unwrap(getOrder(id)), { revalidateOnFocus: false });
  const [nextStatus, setNextStatus] = useState<OrderStatus | "">("");
  const [statusNote, setStatusNote] = useState("");
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [fulfil, setFulfil] = useState<FulfillmentStatus | "">("");
  const [tracking, setTracking] = useState<string | null>(null);
  const [savingFulfil, setSavingFulfil] = useState(false);
  const [note, setNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);
  const [refund, setRefund] = useState(false);
  const [walletReturn, setWalletReturn] = useState(false);

  if (isLoading) return <Skeleton className="h-96" />;
  if (error || !order) return <p role="alert" className="text-error">{(error as Error | undefined)?.message ?? "Order not found"}</p>;

  const allowed = ORDER_TRANSITIONS[order.status];
  const payment = order.payments[0];
  const paid = order.paymentStatus === "PAID" || order.paymentStatus === "PARTIALLY_REFUNDED";
  const trackingValue = tracking ?? order.trackingNumber ?? "";
  const fulfilValue = fulfil || order.fulfillmentStatus;

  return (
    <>
      <PageHeader title={order.orderNumber} subtitle={`Placed ${formatDateTime(order.createdAt)}`} actions={<><StatusBadge status={order.status} /><StatusBadge status={order.paymentStatus} /></>} />

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card p-4 text-sm"><h2 className="mb-2 font-semibold text-secondary">Customer</h2>
          {order.customer ? <><p className="font-medium">{fullName(order.customer)}</p><p>{order.customer.email}</p><p>{order.customer.phone ?? "—"}</p><Link href={`/customers/${order.customer.id}`} className="mt-1 inline-block font-semibold text-primary hover:underline">View customer →</Link></>
            : <><p className="font-medium">Guest</p><p>{order.guestEmail ?? "—"}</p><p>{order.guestPhone ?? "—"}</p></>}
        </section>

        <section className="card space-y-2 p-4 lg:col-span-2">
          <h2 className="font-semibold text-secondary">Status</h2>
          {allowed.length === 0 ? <p className="text-sm text-zinc-500">This order is in a final state ({statusLabel(order.status)}).</p> : (
            <RequireRole role={WRITE_ROLES} fallback={<p className="text-sm text-zinc-500">Current status: {statusLabel(order.status)}</p>}>
              <div className="flex flex-wrap items-end gap-3">
                <Select label={`Change from ${statusLabel(order.status)} to…`} value={nextStatus} onChange={(e) => setNextStatus(e.target.value as OrderStatus)} className="w-52"><option value="">Select status</option>{allowed.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select>
                <div className="min-w-[12rem] flex-1"><Input label="Note (optional)" value={statusNote} onChange={(e) => setStatusNote(e.target.value)} maxLength={1000} /></div>
                <Button disabled={!nextStatus} onClick={() => setConfirmStatus(true)}>Update Status</Button>
              </div>
            </RequireRole>
          )}
          <hr className="my-3 border-zinc-100" />
          <h2 className="font-semibold text-secondary">Fulfillment</h2>
          <RequireRole role={WRITE_ROLES} fallback={<p className="text-sm">{statusLabel(order.fulfillmentStatus)}{order.trackingNumber ? ` · ${order.trackingNumber}` : ""}</p>}>
            <div className="flex flex-wrap items-end gap-3">
              <Select label="Fulfillment status" value={fulfilValue} onChange={(e) => setFulfil(e.target.value as FulfillmentStatus)} className="w-52">{FULFILLMENT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</Select>
              <div className="min-w-[12rem] flex-1"><Input label="Tracking number" value={trackingValue} onChange={(e) => setTracking(e.target.value)} maxLength={100} /></div>
              <Button variant="outline" loading={savingFulfil} disabled={fulfilValue === order.fulfillmentStatus && trackingValue === (order.trackingNumber ?? "")} onClick={async () => {
                setSavingFulfil(true);
                const r = await updateFulfillment(order.id, fulfilValue as FulfillmentStatus, trackingValue);
                setSavingFulfil(false);
                if (r.error) addToast(r.error.message, "error"); else { addToast("Fulfillment updated", "success"); setFulfil(""); setTracking(null); await mutate(); }
              }}>Save fulfillment</Button>
            </div>
          </RequireRole>
        </section>
      </div>

      <section className="card mt-4 overflow-x-auto"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs uppercase text-zinc-500"><tr><th className="px-4 py-3" /><th className="px-4 py-3">Item</th><th className="px-4 py-3">SKU</th><th className="px-4 py-3 text-right">Qty</th><th className="px-4 py-3 text-right">Unit</th><th className="px-4 py-3 text-right">Total</th></tr></thead>
        <tbody className="divide-y divide-zinc-100">{order.items.map((i) => (
          <tr key={i.id}><td className="px-4 py-2">{i.imageUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={i.imageUrl} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <div className="h-10 w-10 rounded-lg bg-zinc-100" />}</td><td className="px-4 py-2 font-medium text-secondary">{i.name}</td><td className="px-4 py-2 font-mono text-xs">{i.sku ?? "—"}</td><td className="px-4 py-2 text-right">{i.quantity}</td><td className="px-4 py-2 text-right">{formatINR(i.price)}</td><td className="px-4 py-2 text-right font-semibold">{formatINR(i.totalAmount)}</td></tr>
        ))}</tbody>
        <tfoot className="text-sm"><tr><td colSpan={5} className="px-4 py-1 text-right text-zinc-500">Subtotal</td><td className="px-4 py-1 text-right">{formatINR(order.subtotal)}</td></tr>
          {toNumber(order.discountAmount) > 0 && <tr><td colSpan={5} className="px-4 py-1 text-right text-zinc-500">Discount</td><td className="px-4 py-1 text-right text-success">−{formatINR(order.discountAmount)}</td></tr>}
          <tr><td colSpan={5} className="px-4 py-1 text-right text-zinc-500">Delivery{order.deliverySpeed === "EXPRESS" ? " (express)" : ""}</td><td className="px-4 py-1 text-right">{toNumber(order.shippingAmount) ? formatINR(order.shippingAmount) : "Free"}</td></tr>
          {order.codFeePaise > 0 && <tr><td colSpan={5} className="px-4 py-1 text-right text-zinc-500">COD handling fee</td><td className="px-4 py-1 text-right">{formatINR(order.codFeePaise / 100)}</td></tr>}
          {order.prepaidDiscountPaise > 0 && <tr><td colSpan={5} className="px-4 py-1 text-right text-zinc-500">Prepaid discount</td><td className="px-4 py-1 text-right text-success">−{formatINR(order.prepaidDiscountPaise / 100)}</td></tr>}
          <tr><td colSpan={5} className="px-4 py-1 text-right text-zinc-500">Tax</td><td className="px-4 py-1 text-right">{formatINR(order.taxAmount)}</td></tr>
          <tr><td colSpan={5} className="px-4 py-2 text-right font-bold">Total</td><td className="px-4 py-2 text-right font-bold">{formatINR(order.totalAmount)}</td></tr>
          {order.walletPaise > 0 && <tr><td colSpan={5} className="px-4 py-1 text-right text-zinc-500">Paid with NutroPact Cash</td><td className="px-4 py-1 text-right">−{formatINR(order.walletPaise / 100)}</td></tr>}
          {order.advanceAmountPaise > 0 && <tr><td colSpan={5} className="px-4 py-1 text-right text-zinc-500">Advance paid online</td><td className="px-4 py-1 text-right">{formatINR(order.advanceAmountPaise / 100)}</td></tr>}
          {order.codAmountPaise > 0 && <tr data-testid="cod-due"><td colSpan={5} className="px-4 py-1 text-right font-semibold text-secondary">Collect on delivery</td><td className="px-4 py-1 text-right font-semibold">{formatINR(order.codAmountPaise / 100)}</td></tr>}</tfoot></table></section>

      <div className="mt-4 grid gap-4 md:grid-cols-2"><AddressCard title="Shipping address" a={order.shippingAddress} /><AddressCard title="Billing address" a={order.billingAddress} /></div>

      <section className="card mt-4 p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-secondary">Payment</h2>
          <RequireRole role={ADMIN_ROLES}><div className="flex gap-2">{order.walletPaise > 0 && order.customer && <Button variant="outline" size="sm" onClick={() => setWalletReturn(true)}>Return wallet money</Button>}{paid && order.walletPaise / 100 < toNumber(order.totalAmount) && <Button variant="danger" size="sm" onClick={() => setRefund(true)}>Issue Refund</Button>}</div></RequireRole></div>
        <p className="mt-1 text-sm" data-testid="payment-method"><span className="text-zinc-500">Method: </span><span className="font-medium">{({ PREPAID: "Online (prepaid)", COD: "Cash on delivery", PARTIAL_COD: "Partial COD", WALLET: "NutroPact Cash" } as const)[order.paymentMethod] ?? order.paymentMethod}</span>
          {order.paymentMethod === "PARTIAL_COD" && <> · advance {formatINR(order.advanceAmountPaise / 100)} · due {formatINR(order.codAmountPaise / 100)}</>}
          {order.walletPaise > 0 && <span data-testid="wallet-paid"> · NutroPact Cash {formatINR(order.walletPaise / 100)} ({formatINR(order.walletCashPaise / 100)} cash + {formatINR(order.walletPromoPaise / 100)} promo)</span>}
          {order.paymentMethod === "COD" && <> · due {formatINR(order.codAmountPaise / 100)}{order.codFeePaise ? ` (incl. ${formatINR(order.codFeePaise / 100)} fee)` : ""}</>}</p>
        {payment ? <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <div className="flex justify-between"><dt className="text-zinc-500">Provider</dt><dd>{payment.provider}</dd></div>
          <div className="flex justify-between"><dt className="text-zinc-500">Amount</dt><dd>{formatINR(payment.amount)}</dd></div>
          <div className="flex justify-between"><dt className="text-zinc-500">Status</dt><dd><StatusBadge status={payment.status} /></dd></div>
          <div className="flex justify-between"><dt className="text-zinc-500">Provider payment ID</dt><dd className="font-mono text-xs">{payment.providerPaymentId ?? "—"}</dd></div>
        </dl> : <p className="mt-2 text-zinc-500">No payment recorded.</p>}
        {order.refunds.length > 0 && <ul className="mt-3 divide-y divide-zinc-100 border-t border-zinc-100">{order.refunds.map((r) => <li key={r.id} className="flex justify-between py-1.5"><span>Refund {formatINR(r.amount)} — {r.reason ?? "—"}</span><span className="text-zinc-500">{statusLabel(r.status)} · {formatDateTime(r.createdAt)}</span></li>)}</ul>}
      </section>

      {(order.utmSource || order.utmMedium || order.utmCampaign || order.utmContent || order.utmTerm) && (
        <section className="card mt-4 p-4 text-sm" aria-label="Marketing attribution"><h2 className="mb-3 font-semibold text-secondary">Marketing attribution (UTM)</h2>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-5">
            {([["Source", order.utmSource], ["Medium", order.utmMedium], ["Campaign", order.utmCampaign], ["Content", order.utmContent], ["Term", order.utmTerm]] as const).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-zinc-500">{k}</dt><dd className="break-words font-medium">{v || "—"}</dd></div>
            ))}
          </dl>
        </section>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className="card p-4 text-sm"><h2 className="mb-3 font-semibold text-secondary">Status history</h2>
          <ol className="space-y-3 border-l-2 border-zinc-200 pl-4">{order.statusHistory.map((h) => <li key={h.id}><p className="font-medium">{h.fromStatus ? `${statusLabel(h.fromStatus)} → ` : ""}{statusLabel(h.toStatus)}</p>{h.note && <p className="text-zinc-600">{h.note}</p>}<p className="text-xs text-zinc-400">{formatDateTime(h.createdAt)}</p></li>)}</ol></section>
        <section className="card p-4 text-sm"><h2 className="mb-3 font-semibold text-secondary">Internal notes</h2>
          {(order.metadata?.internalNotes ?? []).length === 0 ? <p className="text-zinc-500">No notes yet.</p> : <ul className="space-y-2">{order.metadata!.internalNotes!.map((n, i) => <li key={i} className="rounded-lg bg-zinc-50 p-2"><p>{n.note}</p><p className="text-xs text-zinc-400">{formatDateTime(n.createdAt)}</p></li>)}</ul>}
          <RequireRole role={WRITE_ROLES}><div className="mt-3 space-y-2"><Textarea aria-label="New note" rows={2} placeholder="Add an internal note (not visible to the customer)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
            <Button size="sm" loading={addingNote} disabled={!note.trim()} onClick={async () => { setAddingNote(true); const r = await addOrderNote(order.id, note.trim()); setAddingNote(false); if (r.error) addToast(r.error.message, "error"); else { addToast("Note added", "success"); setNote(""); await mutate(); } }}>Add Note</Button></div></RequireRole>
        </section>
      </div>

      <ConfirmDialog open={confirmStatus} onOpenChange={setConfirmStatus} destructive={nextStatus === "CANCELLED"} title={`Move order to ${statusLabel(nextStatus || "")}?`} confirmLabel="Update Status"
        description={nextStatus === "CANCELLED" ? "Cancelling releases reserved stock. If the order is paid, a refund is still required." : "The customer's order history is updated and this is recorded in the audit log."}
        onConfirm={async () => { const r = await updateOrderStatus(order.id, nextStatus as OrderStatus, statusNote); if (r.error) { addToast(r.error.message, "error"); return; } addToast("Status updated", "success"); setNextStatus(""); setStatusNote(""); await mutate(); }} />
      {walletReturn && <WalletReturnModal order={order} onClose={() => setWalletReturn(false)} onDone={() => { setWalletReturn(false); void mutate(); }} />}
      {refund && <RefundModal order={order} onClose={() => setRefund(false)} onDone={() => { setRefund(false); void mutate(); }} />}
    </>
  );
}
