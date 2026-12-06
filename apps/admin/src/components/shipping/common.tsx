"use client";

import { useState } from "react";
import { useToast } from "@/context/ToastContext";
import type { ApiResult } from "@/lib/api/client";
import { Skeleton } from "@/components/ui/Skeleton";

/** disabled → loading → done flow for mutating actions: `run(key, call, "Done message")`; `busy === key` while in flight. */
export function useRun(after?: () => unknown) {
  const { addToast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async <T,>(key: string, call: () => Promise<ApiResult<T>>, success: string) => {
    setBusy(key);
    const r = await call();
    setBusy(null);
    if (r.error) { addToast(r.error.message, "error"); return null; }
    addToast(success, "success");
    await after?.();
    return r.data;
  };
  return { run, busy };
}

export function CardsSkeleton({ n = 3 }: { n?: number }) {
  return <div className="space-y-3" aria-busy="true">{Array.from({ length: n }).map((_, i) => <Skeleton key={i} className="h-36 w-full rounded-xl" />)}</div>;
}

export const customerOf = (o: { shippingAddress: { firstName?: string; lastName?: string } | null; customer: { firstName: string; lastName: string } | null; guestEmail?: string | null }) =>
  `${o.shippingAddress?.firstName ?? o.customer?.firstName ?? ""} ${o.shippingAddress?.lastName ?? o.customer?.lastName ?? ""}`.trim() || o.guestEmail || "Customer";
export const phoneOf = (o: { shippingAddress: { phone?: string } | null; customer: { phone: string | null } | null; guestPhone?: string | null }) => o.shippingAddress?.phone ?? o.customer?.phone ?? o.guestPhone ?? "";
export const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
