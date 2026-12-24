"use client";

import useSWR from "swr";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { unwrap } from "@/lib/api/client";
import { listPages } from "@/lib/api/cms";
import { PageForm } from "./PageForm";
import { WhereUsedPanel } from "./WhereUsedPanel";

/** There is no GET /admin/cms/pages/:id, so the page is found in the list (search-less, first 100). */
export function EditPage({ id }: { id: string }) {
  const { data, error, isLoading } = useSWR(["cms-page", id], async () => (await unwrap(listPages({ limit: 100 }))).data.find((p) => p.id === id) ?? null, { revalidateOnFocus: false });
  return (
    <>
      <PageHeader title={data ? `Edit: ${data.title}` : "Edit page"} />
      {isLoading ? <Skeleton className="h-96" /> : error ? <p role="alert" className="text-error">{(error as Error).message}</p> : !data ? <p role="alert" className="text-error">Page not found</p> : (
        <>
          <WhereUsedPanel targetType="page" targetId={id} label="page" />
          <PageForm page={data} />
        </>
      )}
    </>
  );
}
