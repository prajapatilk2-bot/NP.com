"use client";

import useSWR from "swr";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { unwrap } from "@/lib/api/client";
import { listPages, getPageWhereUsed } from "@/lib/api/cms";
import { PageForm } from "./PageForm";

/** There is no GET /admin/cms/pages/:id, so the page is found in the list (search-less, first 100). */
export function EditPage({ id }: { id: string }) {
  const { data, error, isLoading } = useSWR(["cms-page", id], async () => (await unwrap(listPages({ limit: 100 }))).data.find((p) => p.id === id) ?? null, { revalidateOnFocus: false });
  const { data: whereUsed, isLoading: wuLoading } = useSWR(["cms-where-used", id], async () => (await unwrap(getPageWhereUsed(id))), { revalidateOnFocus: false, enabled: !!data });
  return (
    <>
      <PageHeader title={data ? `Edit: ${data.title}` : "Edit page"} />
      {isLoading ? <Skeleton className="h-96" /> : error ? <p role="alert" className="text-error">{(error as Error).message}</p> : !data ? <p role="alert" className="text-error">Page not found</p> : (
        <>
          <div className="mb-4">
            <h3 className="font-semibold text-secondary mb-2">Where used</h3>
            {wuLoading ? <Skeleton className="h-24" /> : (
              <div className="rounded-lg border p-3">
                {whereUsed && (
                  whereUsed.menus.length === 0 && whereUsed.banners.length === 0 && whereUsed.blocks.length === 0 ? (
                    <p className="text-sm text-zinc-500">Not linked from any menus, banners, or blocks.</p>
                  ) : (
                    <div className="bg-amber-50 border border-amber-200 rounded p-3">
                      <p className="font-semibold text-amber-800 mb-1">This page is linked from:</p>
                      <ul className="list-disc list-inside mt-1 space-y-1 text-sm text-amber-700">
                        {whereUsed.menus.map((m) => <li key={m.id} className="text-amber-700">Menu “{m.name}” ({m.location ?? "header"})</li>)}
                        {whereUsed.banners.map((b) => <li key={b.id} className="text-amber-700">Banner “{b.name}”</li>)}
                        {whereUsed.blocks.map((b) => <li key={`${b.type}-${b.id}-${b.field}`} className="text-amber-700">{b.type} “{b.id}” (field {b.field})</li>)}
                      </ul>
                      <p className="text-xs text-amber-600 mt-2">Remove those links before deleting this page.</p>
                    </div>
                  )
                )}
              </div>
            )}
          </div>
          <PageForm page={data} />
        </>
      )}
    </>
  );
}
