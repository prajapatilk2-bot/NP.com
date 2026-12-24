import type { Metadata } from "next";
import { ContactMessagesList } from "@/components/cms/ContactMessagesList";

export const metadata: Metadata = { title: "Contact Submissions" };
export default function Page() { return <ContactMessagesList />; }
