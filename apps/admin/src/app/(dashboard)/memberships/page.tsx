import type { Metadata } from "next";
import { MembershipPlansList } from "@/components/memberships/MembershipPlansList";

export const metadata: Metadata = { title: "Membership Plans" };
export default function Page() { return <MembershipPlansList />; }
