"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { unwrap } from "@/lib/api/client";
import { configureProvider, getProvider, setProviderEnabled, testProvider } from "@/lib/api/shipping";
import { useRun } from "./common";

/** Credentials are write-only: the form never receives the saved values, only { isSet, hint }. Blank = unchanged. */
export function ProviderConfigure({ id }: { id: string }) {
  const { data, isLoading, error, mutate } = useSWR(["shipping-provider", id], () => unwrap(getProvider(id)));
  const { run, busy } = useRun(() => mutate());
  const [vals, setVals] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  if (isLoading) return <div className="space-y-3"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64 w-full rounded-xl" /></div>;
  if (error || !data) return <p role="alert" className="rounded-lg bg-error/10 p-3 text-sm text-error">{(error as Error | undefined)?.message ?? "Provider not found"}</p>;

  const save = async () => {
    const fields = Object.fromEntries(Object.entries(vals).filter(([, v]) => v.trim()));
    if (!Object.keys(fields).length) return;
    if (await run("save", () => configureProvider(id, fields), "Credentials saved")) setVals({});
  };
  const test = async () => {
    setResult(null);
    const r = await run("test", () => testProvider(id), "Test finished");
    if (r) setResult(r);
  };
  const dirty = Object.values(vals).some((v) => v.trim());

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader title={`Configure ${data.name}`} subtitle={`${data.type} · saved values are never shown — leave a field blank to keep it unchanged`} actions={<Button asChild variant="outline"><Link href="/shipping/providers">Back</Link></Button>} />
      <div className="card space-y-4 p-5">
        {data.credentials.map((f) => (
          <Input key={f.key} label={f.label} type={f.secret ? "password" : "text"} autoComplete="off" value={vals[f.key] ?? ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}
            placeholder={f.isSet ? (f.hint ?? "•••••••• (saved)") : "Not set"} hint={f.isSet ? "Saved — type a new value to replace it" : undefined} />
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <Button loading={busy === "save"} disabled={!dirty || busy === "save"} onClick={save}>Save credentials</Button>
          <Button variant="outline" loading={busy === "test"} disabled={busy === "test" || dirty} onClick={test} title={dirty ? "Save first, then test" : undefined}>Test connection</Button>
          {result && (result.ok
            ? <span role="status" className="flex items-center gap-1 text-sm font-semibold text-green-700"><CheckCircle2 className="h-4 w-4" aria-hidden />Connected — {result.message}</span>
            : <span role="alert" className="flex items-center gap-1 text-sm font-semibold text-error"><XCircle className="h-4 w-4" aria-hidden />{result.message}</span>)}
        </div>
      </div>
      <div className="card flex items-center justify-between p-5">
        <div><p className="font-semibold">Provider enabled</p><p className="text-sm text-zinc-500">Enabled providers are queried for rates when an order ships.</p></div>
        <Switch checked={data.isEnabled} disabled={busy === "enable"} label="Enabled" onCheckedChange={(v) => run("enable", () => setProviderEnabled(id, v), v ? "Provider enabled" : "Provider disabled")} />
      </div>
      <p className="text-xs text-zinc-500">Webhook URL for the courier: <code className="rounded bg-zinc-100 px-1">{`{API}/api/v1/shipping/webhook/${id}`}</code></p>
    </div>
  );
}
