import type { Metadata } from "next";
import { CouponUsageView } from "@/components/coupons/CouponUsageView";

export const metadata: Metadata = { title: "Coupon Usage" };
export default function Page({ params }: { params: { id: string } }) { return <CouponUsageView id={params.id} />; }
