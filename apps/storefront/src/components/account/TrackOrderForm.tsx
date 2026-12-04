"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { SafeImage } from "@/components/ui/SafeImage";
import { trackOrder } from "@/lib/api/orders";
import { formatDate, formatINR } from "@/lib/format";
import type { TrackedOrder } from "@/types/api";
import { OrderStatusBadge } from "./OrderStatusBadge";

const schema = z.object({ orderNumber: z.string().trim().min(1, "Enter your order number"), email: z.string().trim().email("Enter a valid email") });
type Values = z.infer<typeof schema>;

export function TrackOrderForm() {
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema) });
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (v: Values) => {
    setError(null);
    setOrder(null);
    const r = await trackOrder(v.email, v.orderNumber);
    if (r.error) setError(r.error.status === 404 ? "We couldn't find an order matching those details." : r.error.message);
    else setOrder(r.data);
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-10 sm:px-6">
      <h1 className="font-display text-3xl font-extrabold text-secondary">Track your order</h1>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-4">
        <Input label="Order number" placeholder="e.g. NP-20260101-0001" error={errors.orderNumber?.message} disabled={isSubmitting} {...register("orderNumber")} />
        <Input label="Email used at checkout" type="email" autoComplete="email" error={errors.email?.message} disabled={isSubmitting} {...register("email")} />
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting} disabled={isSubmitting}>Track order</Button>
      </form>
      {order && (
        <section className="card mt-8 space-y-4 p-5" aria-live="polite">
          <div className="flex items-center justify-between"><h2 className="font-display font-bold text-secondary">{order.orderNumber}</h2><OrderStatusBadge status={order.status} /></div>
          <p className="text-sm text-zinc-600">Placed {formatDate(order.createdAt)} · {formatINR(order.totalAmount)}</p>
          {order.trackingNumber && <p className="text-sm">Tracking number: <span className="font-semibold">{order.trackingNumber}</span></p>}
          {order.shippingTo.city && <p className="text-sm text-zinc-600">Shipping to {order.shippingTo.city}, {order.shippingTo.state} {order.shippingTo.pincode}</p>}
          <ul className="divide-y divide-zinc-100">{order.items.map((i, idx) => (
            <li key={idx} className="flex items-center gap-3 py-3 text-sm"><div className="relative h-12 w-12 overflow-hidden rounded-lg bg-zinc-50"><SafeImage src={i.imageUrl} alt={i.name} fill sizes="48px" className="object-cover" /></div><span className="flex-1">{i.name} × {i.quantity}</span></li>
          ))}</ul>
          <ol className="space-y-2 border-l-2 border-zinc-200 pl-4 text-sm">{order.statusHistory.map((h, i) => <li key={i}><OrderStatusBadge status={h.toStatus} /> <span className="ml-2 text-zinc-500">{formatDate(h.createdAt)}</span></li>)}</ol>
        </section>
      )}
    </div>
  );
}
