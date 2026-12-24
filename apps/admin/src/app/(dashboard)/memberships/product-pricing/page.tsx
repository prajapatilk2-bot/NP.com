import type { Metadata } from "next";
import { MemberProductPricingList } from "@/components/memberships/MemberProductPricingList";

export const metadata: Metadata = { title: "Member Product Pricing" };
export default function Page() { return <MemberProductPricingList />; }
