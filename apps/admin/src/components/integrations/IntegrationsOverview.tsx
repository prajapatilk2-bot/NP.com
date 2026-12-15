"use client";

import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { unwrap } from "@/lib/api/client";
import { getIntegrationStatus, PLATFORMS, testIntegration, type IntegrationPlatform, type TestResult } from "@/lib/api/integrations";
import { cn } from "@/lib/cn";
import { ProviderSections } from "./ProviderSections";
import { GooglePlacesCard } from "@/components/testimonials/GooglePlacesCard";
import { CloudinaryCard } from "./CloudinaryCard";
import { TestResultView } from "./TestResultView";

const ADMINS = ["ADMIN"] as const;

export function IntegrationsOverview() {
  const status = useSWR("integration-status", () => unwrap(getIntegrationStatus()), { revalidateOnFocus: false, refreshInterval: 60_000 });
  const [testing, setTesting] = useState<IntegrationPlatform | null>(null);
  const [results, setResults] = useState<Partial<Record<IntegrationPlatform, TestResult>>>({});

  const test = async (id: IntegrationPlatform) => {
    setTesting(id);
    const r = await testIntegration(id);
    setTesting(null);
    setResults((x) => ({ ...x, [id]: r.error ? { success: false, error: r.error.message } : r.data }));
  };

  return (
    <RequireRole role={[...ADMINS]} fallback={<p className="text-zinc-500">You don’t have access to Integrations.</p>}>
      <PageHeader title="Integrations" subtitle="Ad platforms, payment gateways, SMS and WhatsApp providers"
        actions={<Button asChild variant="outline"><Link href="/integrations/events">Event log{status.data && status.data.deadTotal > 0 ? ` · ${status.data.deadTotal} dead` : ""}</Link></Button>} />
      {status.error && <p role="alert" className="mb-4 text-sm text-error">{(status.error as Error).message}</p>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {PLATFORMS.map((p) => {
          const s = status.data?.[p.id];
          return (
            <div key={p.id} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <div><h2 className="font-display text-lg font-bold text-secondary">{p.name}</h2><p className="text-sm text-zinc-500">{p.blurb}</p></div>
                {status.isLoading ? <Skeleton className="h-6 w-24" /> : (
                  <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", s?.configured ? "bg-success/10 text-green-700" : "bg-zinc-100 text-zinc-600")}>{s?.configured ? "Connected" : "Not configured"}</span>
                )}
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                {([["Sent today", s?.eventsSentToday], ["Failed today", s?.failedToday], ["Dead", s?.dead]] as const).map(([label, v]) => (
                  <div key={label} className="rounded-lg bg-zinc-50 p-2"><dd className={cn("font-display text-xl font-extrabold", label !== "Sent today" && (v ?? 0) > 0 ? "text-error" : "text-secondary")}>{status.isLoading ? "…" : (v ?? 0)}</dd><dt className="text-xs text-zinc-500">{label}</dt></div>
                ))}
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button asChild variant="outline"><Link href={`/integrations/${p.id}`}>Configure</Link></Button>
                <Button variant="outline" loading={testing === p.id} disabled={!s?.configured || testing !== null} onClick={() => void test(p.id)}>Test connection</Button>
              </div>
              {!s?.configured && !status.isLoading && <p className="mt-2 text-xs text-zinc-500">Add credentials under Configure to enable server-side events.</p>}
              {results[p.id] && <TestResultView result={results[p.id] as TestResult} />}
            </div>
          );
        })}
        <GooglePlacesCard />
        <CloudinaryCard />
      </div>
      <ProviderSections />
    </RequireRole>
  );
}
