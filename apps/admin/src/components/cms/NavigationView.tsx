"use client";

import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { Textarea } from "@/components/ui/FormField";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { listMenus, updateMenu } from "@/lib/api/cms";
import type { NavMenu } from "@/types/api";

const LOCATIONS = ["header", "footer", "mobile"] as const;

function MenuTab({ location, menu, onSaved }: { location: string; menu?: NavMenu; onSaved: () => void }) {
  const { addToast } = useToast();
  const [editing, setEditing] = useState(false);
  const [json, setJson] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const items = menu?.items ?? [];

  const begin = () => { setJson(JSON.stringify(items, null, 2)); setError(null); setEditing(true); };
  const validate = (): Record<string, unknown>[] | null => {
    try {
      const v = JSON.parse(json);
      if (!Array.isArray(v) || v.some((x) => typeof x !== "object" || x === null || Array.isArray(x))) throw new Error("Must be a JSON array of objects");
      setError(null);
      return v;
    } catch (e) { setError((e as Error).message); return null; }
  };

  return (
    <>
      <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs uppercase text-zinc-500"><tr><th className="px-4 py-3">Label</th><th className="px-4 py-3">URL</th><th className="px-4 py-3">Sort order</th><th className="px-4 py-3">Children</th></tr></thead>
        <tbody className="divide-y divide-zinc-100">{items.length === 0 ? <tr><td colSpan={4} className="px-4 py-8 text-center text-zinc-500">No items in the {location} menu.</td></tr> : items.map((it, i) => <tr key={i}><td className="px-4 py-2 font-medium text-secondary">{it.label ?? "—"}</td><td className="px-4 py-2 font-mono text-xs">{it.href ?? it.url ?? "—"}</td><td className="px-4 py-2">{it.sortOrder ?? i}</td><td className="px-4 py-2">{it.children?.length ?? 0}</td></tr>)}</tbody></table></div>
      <RequireRole role={WRITE_ROLES}>
        {editing ? (
          <div className="mt-4 space-y-3">
            <Textarea label="Items JSON" rows={14} className="font-mono text-xs" value={json} onChange={(e) => setJson(e.target.value)} error={error ?? undefined} />
            <div className="flex gap-3"><Button onClick={() => validate() && setConfirm(true)}>Save</Button><Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button></div>
          </div>
        ) : <Button variant="outline" className="mt-4" onClick={begin}>Edit as JSON</Button>}
      </RequireRole>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={`Update ${location} menu?`} confirmLabel="Save menu" description="This changes the live storefront navigation."
        onConfirm={async () => { const v = validate(); if (!v) return; const r = await updateMenu(location, v); if (r.error) { addToast(r.error.message, "error"); return; } addToast("Menu saved", "success"); setEditing(false); onSaved(); }} />
    </>
  );
}

export function NavigationView() {
  const { data, error, isLoading, mutate } = useSWR("cms-menus", () => unwrap(listMenus()), { revalidateOnFocus: false });
  return (
    <>
      <PageHeader title="Navigation" subtitle="Header, footer and mobile menus" />
      {isLoading ? <Skeleton className="h-48" /> : error ? <p role="alert" className="text-error">{(error as Error).message}</p> : (
        <Tabs defaultValue="header">
          <TabsList>{LOCATIONS.map((l) => <TabsTrigger key={l} value={l}>{l[0]!.toUpperCase() + l.slice(1)}</TabsTrigger>)}</TabsList>
          {LOCATIONS.map((l) => <TabsContent key={l} value={l}><MenuTab location={l} menu={data?.find((m) => m.location === l)} onSaved={() => void mutate()} /></TabsContent>)}
        </Tabs>
      )}
    </>
  );
}
