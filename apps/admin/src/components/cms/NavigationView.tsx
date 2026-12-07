"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { listMenus, updateMenu } from "@/lib/api/cms";
import { readDraft, snapshot, summarize, validateDraft, writeDraft, type Draft, type NavLocation } from "@/lib/nav";
import type { NavMenu } from "@/types/api";
import { FooterTab } from "./nav/FooterTab";
import { HeaderTab } from "./nav/HeaderTab";
import { MobileTab } from "./nav/MobileTab";

const LOCATIONS: { key: NavLocation; label: string }[] = [{ key: "header", label: "Header" }, { key: "footer", label: "Footer" }, { key: "mobile", label: "Mobile" }];

type State = Record<NavLocation, { draft: Draft; saved: string }>;
const build = (menus: NavMenu[] | undefined): State => Object.fromEntries(LOCATIONS.map(({ key }) => { const d = readDraft(key, menus?.find((m) => m.location === key)); return [key, { draft: d, saved: snapshot(key, d) }]; })) as State;

export function NavigationView() {
  const { addToast } = useToast();
  const { data, error, isLoading, mutate } = useSWR("cms-menus", () => unwrap(listMenus()), { revalidateOnFocus: false });
  const [state, setState] = useState<State | null>(null);
  const [tab, setTab] = useState<NavLocation>("header");
  const [confirm, setConfirm] = useState<NavLocation | "all" | null>(null);
  const loaded = useRef(false);

  useEffect(() => { if (data && !loaded.current) { loaded.current = true; setState(build(data)); } }, [data]);
  const dirtyOf = (l: NavLocation) => !!state && snapshot(l, state[l].draft) !== state[l].saved;
  const dirty = LOCATIONS.filter((l) => dirtyOf(l.key)).map((l) => l.key);
  useEffect(() => {
    if (!dirty.length) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty.length]);

  const setDraft = (l: NavLocation, d: Draft) => setState((s) => (s ? { ...s, [l]: { ...s[l], draft: d } } : s));

  const trySave = (target: NavLocation | "all") => {
    const locs = target === "all" ? dirty : [target];
    const problems = locs.flatMap((l) => validateDraft(l, state![l].draft).errors.map((e) => `${l}: ${e}`));
    if (problems.length) { addToast(problems[0]! + (problems.length > 1 ? ` (+${problems.length - 1} more)` : ""), "error"); return; }
    setConfirm(target);
  };
  const doSave = async (target: NavLocation | "all") => {
    const locs = target === "all" ? dirty : [target];
    for (const l of locs) {
      const w = writeDraft(l, state![l].draft);
      const r = await updateMenu(l, w.items, w.config);
      if (r.error) { addToast(`${l}: ${r.error.message}`, "error"); return; }
      setState((s) => (s ? { ...s, [l]: { ...s[l], saved: snapshot(l, s[l].draft) } } : s));
    }
    addToast(locs.length > 1 ? "Navigation saved" : `${locs[0]![0]!.toUpperCase() + locs[0]!.slice(1)} navigation saved`, "success");
    void mutate();
  };

  return (
    <>
      <PageHeader title="Navigation" subtitle="Header, footer and mobile menus" />
      {isLoading || (data && !state) ? <Skeleton className="h-48" /> : error ? <p role="alert" className="text-error">{(error as Error).message}</p> : state && (
        <Tabs value={tab} onValueChange={(v) => setTab(v as NavLocation)}>
          {dirty.length > 0 && (
            <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm text-yellow-900">
              <span>Unsaved changes in: {dirty.join(", ")}</span>
              <RequireRole role={WRITE_ROLES}><Button size="sm" onClick={() => trySave("all")}>Save all</Button></RequireRole>
            </div>
          )}
          <TabsList>{LOCATIONS.map((l) => <TabsTrigger key={l.key} value={l.key}><span className="inline-flex items-center gap-1.5">{l.label}{dirtyOf(l.key) && <span aria-label="Unsaved changes" title="Unsaved changes" className="h-2 w-2 rounded-full bg-yellow-400" />}</span></TabsTrigger>)}</TabsList>
          {LOCATIONS.map(({ key, label }) => {
            const d = state[key].draft, v = validateDraft(key, d);
            const props = { draft: d, onChange: (n: Draft) => setDraft(key, n), bad: v.bad };
            return (
              <TabsContent key={key} value={key}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-zinc-600">{summarize(key, d)}</p>
                  <RequireRole role={WRITE_ROLES}><Button disabled={!dirtyOf(key)} onClick={() => trySave(key)}>Save {label}</Button></RequireRole>
                </div>
                <fieldset disabled={false}>
                  {key === "header" ? <HeaderTab {...props} /> : key === "footer" ? <FooterTab {...props} /> : <MobileTab {...props} />}
                </fieldset>
              </TabsContent>
            );
          })}
        </Tabs>
      )}
      <ConfirmDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)} title={confirm === "all" ? "Save all navigation changes?" : `Update ${confirm ?? ""} navigation?`} confirmLabel="Save" description="This changes the live storefront navigation."
        onConfirm={async () => { if (confirm) await doSave(confirm); }} />
    </>
  );
}
