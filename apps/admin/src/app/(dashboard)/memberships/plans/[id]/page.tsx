import type { Metadata } from "next";
import { MembershipPlanEditor } from "@/components/memberships/MembershipPlanEditor";

export const metadata: Metadata = { title: "Edit Membership Plan" };
export default function Page({ params }: { params: { id: string } }) { return <MembershipPlanEditor isNew={false} planId={params.id} />; }
