import type { Metadata } from "next";
import { RequireRole } from "@/components/RequireRole";
import { SeoSettingsView } from "@/components/seo/SeoSettingsView";
import { WRITE_ROLES } from "@/hooks/useAdminRole";

export const metadata: Metadata = { title: "SEO" };
export default function Page() { return <RequireRole role={WRITE_ROLES} fallback={<p className="text-sm text-zinc-500">You don&apos;t have access to SEO settings.</p>}><SeoSettingsView /></RequireRole>; }
