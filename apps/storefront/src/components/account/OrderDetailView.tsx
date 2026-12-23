"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { SafeImage } from "@/components/ui/SafeImage";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/context/ToastContext";
import { cancelOrder, getOrder } from "@/lib/api/orders";
import { formatDateTime, formatINR, statusLabel } from "@/lib/format";
import type { Order } from "@/types/api";
import { OrderStatusBadge } from "./OrderStatusBadge";

export function OrderDetailView({ orderNumber }: { orderNumber: string }) {
  const { addToast } = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  useEffect(() => { getOrder(orderNumber).then((r) => (r.error ? setError(r.error.status === 404 ? "Order not found." : r.error.message) : setOrder(r.data))); }, [orderNumber]);

  const cancel = async () => {
    if (!window.confirm("Cancel this order?")) return;
    setCancelling(true);
    const r = await cancelOrder(orderNumber);
    setCancelling(false);
    if (r.error) addToast(r.error.message, "error"); else { setOrder(r.data); addToast("Order cancelled", "success"); }
  };

  if (error) return <p className="py-10 text-center text-zinc-600">{error}</p>;
  if (!order) return <Skeleton className="h-64 w-full rounded-xl" />;
  const cancellable = order.status === "PENDING" || order.status === "CONFIRMED";
  const a = order.shippingAddress;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="font-display text-2xl font-extrabold text-secondary">{order.orderNumber}</h1><OrderStatusBadge status={order.status} /></div>
      <p className="text-sm text-zinc-600">Placed {formatDateTime(order.createdAt)} · Payment: {statusLabel(order.paymentStatus)}</p>
      <ul className="card divide-y divide-zinc-100 p-4">{order.items.map((i, idx) => (
        <li key={idx} className="flex items-center gap-3 py-3"><div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-50"><SafeImage src={i.imageUrl} alt={i.name} fill sizes="56px" className="object-cover" /></div><div className="flex-1 text-sm"><p className="font-semibold text-secondary">{i.name}</p><p className="text-zinc-500">Qty {i.quantity}</p></div><p className="text-sm font-bold">{formatINR(Number(i.price) * i.quantity)}</p></li>
      ))}</ul>
      <div className="grid gap-4 sm:grid-cols-2">
        {a && <div className="card p-4 text-sm"><h2 className="mb-1 font-semibold text-secondary">Shipping address</h2><p>{a.firstName} {a.lastName}</p><p>{a.addressLine1}{a.addressLine2 ? `, ${a.addressLine2}` : ""}</p><p>{a.city}, {a.state} {a.pincode}</p><p>{a.phone}</p></div>}
        <dl className="card space-y-1.5 p-4 text-sm">
          <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatINR(order.subtotal)}</dd></div>
          {Number(order.discountAmount) > 0 && <div className="flex justify-between text-success"><dt>Discount</dt><dd>−{formatINR(order.discountAmount)}</dd></div>}
          <div className="flex justify-between"><dt>Shipping</dt><dd>{Number(order.shippingAmount) ? formatINR(order.shippingAmount) : "Free"}</dd></div>
          <div className="flex justify-between"><dt>Tax</dt><dd>{formatINR(order.taxAmount)}</dd></div>
          <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-bold"><dt>Total</dt><dd>{formatINR(order.totalAmount)}</dd></div>
          {!!order.walletPaise && <div className="flex justify-between text-zinc-600" data-testid="order-wallet"><dt>Paid with NutroPact Cash</dt><dd>−{formatINR(order.walletPaise / 100)}</dd></div>}
        </dl>
      </div>
      {cancellable && <Button variant="outline" onClick={cancel} loading={cancelling} disabled={cancelling}>Cancel order</Button>}
    </div>
  );
}
