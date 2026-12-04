import type { Metadata } from "next";
import { IntegrationEvents } from "@/components/integrations/IntegrationEvents";

export const metadata: Metadata = { title: "Integration events" };
export default function Page() { return <IntegrationEvents />; }
