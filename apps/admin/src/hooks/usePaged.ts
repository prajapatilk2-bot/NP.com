"use client";

import { useState } from "react";
import useSWR from "swr";
import type { ApiResult, Paginated } from "@/lib/api/client";
import { unwrap } from "@/lib/api/client";

/** Page + search + filter state wrapped around an SWR list fetch. Changing a filter resets to page 1. */
export function usePaged<T, F extends Record<string, unknown>>(key: string, fetcher: (q: { page: number; limit: number; search?: string } & F) => Promise<ApiResult<Paginated<T>>>, initialFilters: F, limit = 20) {
  const [page, setPage] = useState(1);
  const [search, setSearchRaw] = useState("");
  const [filters, setFiltersRaw] = useState<F>(initialFilters);
  const swr = useSWR([key, page, limit, search, JSON.stringify(filters)], () => unwrap(fetcher({ page, limit, search: search || undefined, ...filters })), { keepPreviousData: true, revalidateOnFocus: false });
  return {
    rows: swr.data?.data ?? [], total: swr.data?.total ?? 0, totalPages: swr.data?.totalPages ?? 1, page,
    loading: swr.isLoading, error: swr.error ? (swr.error as Error).message : null, mutate: swr.mutate,
    setPage, search, setSearch: (v: string) => { setSearchRaw(v); setPage(1); },
    filters, setFilter: <K extends keyof F>(k: K, v: F[K]) => { setFiltersRaw((f) => ({ ...f, [k]: v })); setPage(1); },
  };
}
