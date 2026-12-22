import type { Metadata } from "next";
import { RequireRole } from "@/components/RequireRole";
import { PaymentsDeliveryView } from "@/components/payments-delivery/PaymentsDeliveryView";
import { ADMIN_ROLES } from "@/hooks/useAdminRole";

export const metadata: Metadata = { title: "Payments & Delivery" };
export default function Page() {
  return <RequireRole role={ADMIN_ROLES} fallback={<p className="card p-6 text-sm text-zinc-500">Only admins can change payment and delivery settings.</p>}><PaymentsDeliveryView /></RequireRole>;
}
