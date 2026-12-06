"use client";

import { ProductRecommendations } from "@/components/recommendations/ProductRecommendations";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAdPixels } from "@/hooks/useAdPixels";
import { takeLastCampaignClick, track } from "@/lib/analytics";
import { getOrder } from "@/lib/api/orders";
import { formatINR, statusLabel } from "@/lib/format";
import type { Order } from "@/types/api";

export function SuccessView({ orderNumber }: { orderNumber: string }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [loaded, setLoaded] = useState(false);
  const pixels = useAdPixels();
  useEffect(() => {
    getOrder(orderNumber).then((r) => {
      if (r.data) {
        setOrder(r.data);
        // One PURCHASE event per order per browser session; includes the last ad click (<= 7 days old), which is then cleared.
        try {
          const flag = `np_purchase_tracked_${orderNumber}`;
          if (!window.sessionStorage.getItem(flag)) {
            window.sessionStorage.setItem(flag, "1");
            const click = takeLastCampaignClick();
            // Browser pixels share the id `purchase_<orderNumber>` with the server-side event (sent when the order is confirmed).
            pixels.purchase({ orderNumber, value: Number(r.data.totalAmount), items: r.data.items.map((i) => ({ id: i.productId ?? i.sku ?? i.name, name: i.name, price: Number(i.price), quantity: i.quantity })) });
            track("PURCHASE", { eventId: `purchase_${orderNumber}`, orderId: r.data.id, orderNumber, value: Number(r.data.totalAmount), ...(click ? { campaignId: click.campaignId, creativeId: click.creativeId, platform: click.platform, clickedAt: click.clickedAt } : {}) });
          }
        } catch { /* analytics must never affect the page */ }
      }
      setLoaded(true);
    });
  }, [orderNumber]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
    <div className="mx-auto max-w-lg px-4 py-14 text-center">
      <CheckCircle2 className="mx-auto h-16 w-16 text-success" aria-hidden />
      <h1 className="mt-4 font-display text-3xl font-extrabold text-secondary">Thank you for your order!</h1>
      <p className="mt-2 text-zinc-600">Order <span className="font-semibold">{orderNumber}</span> {order?.paymentMethod === "COD" ? "is placed. We will message you on WhatsApp to confirm it before dispatch." : "is confirmed."}</p>
      {!loaded ? <Skeleton className="mx-auto mt-6 h-20 w-full rounded-xl" /> : order && (
        <div className="card mt-6 space-y-1 p-4 text-sm text-left">{order.paymentMethod === "COD" || order.paymentMethod === "PARTIAL_COD"
          ? <><p>Order total: <b>{formatINR(order.totalAmount)}</b></p>{order.paymentMethod === "PARTIAL_COD" && order.payments?.[0] && <p>Advance paid: <b>{formatINR(order.payments[0].amount)}</b> · Due on delivery: <b>{formatINR(Number(order.totalAmount) - Number(order.payments[0].amount))}</b></p>}{order.paymentMethod === "COD" && <p>Pay <b>{formatINR(order.totalAmount)}</b> on delivery</p>}</>
          : <><p>Total paid: <b>{formatINR(order.totalAmount)}</b></p><p>Payment: {statusLabel(order.paymentStatus)}</p></>}<p>{order.items.length} item{order.items.length === 1 ? "" : "s"}</p></div>
      )}
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"><Button asChild><Link href={`/account/orders/${orderNumber}`}>View order</Link></Button><Button asChild variant="outline"><Link href="/products">Continue shopping</Link></Button></div>
    </div>
    <ProductRecommendations title="You Might Like These Next" endpoint="/recommendations/for-you" sourceContext="post_purchase" />
    </>
  );
}
