import type { Metadata } from "next";
import { MembershipSubscribersList } from "@/components/memberships/MembershipSubscribersList";

export const metadata: Metadata = { title: "Members" };
export default function Page() { return <MembershipSubscribersList />; }
