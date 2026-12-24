import type { Metadata } from "next";
import { MembershipPlanEditor } from "@/components/memberships/MembershipPlanEditor";

export const metadata: Metadata = { title: "New Membership Plan" };
export default function Page() { return <MembershipPlanEditor isNew={true} />; }
