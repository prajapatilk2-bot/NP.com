"use client";

import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type RowSelectionState, type SortingState } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Inbox, Search } from "lucide-react";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button } from "./Button";
import { EmptyState } from "./EmptyState";

interface Props<T> {
  columns: ColumnDef<T, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  data: T[];
  loading?: boolean;
  error?: string | null;
  getRowId?: (row: T) => string;
  /** Server-side pagination. Omit for a single-page table. */
  pagination?: { page: number; totalPages: number; total: number; onPageChange: (p: number) => void };
  /** Debounced search box (server-side: refetch on change). */
  search?: { value: string; onChange: (v: string) => void; placeholder?: string };
  selectable?: boolean;
  onSelectionChange?: (rows: T[]) => void;
  toolbar?: ReactNode;
  emptyTitle?: string;
  emptyText?: string;
  renderExpanded?: (row: T) => ReactNode;
  skeletonRows?: number;
}

/** @tanstack/react-table wrapper. Sorting applies to the rows on the current page; paging/search are server-driven. */
export function DataTable<T>({ columns, data, loading, error, getRowId, pagination, search, selectable, onSelectionChange, toolbar, emptyTitle = "Nothing here yet", emptyText, renderExpanded, skeletonRows = 6 }: Props<T>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selection, setSelection] = useState<RowSelectionState>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [term, setTerm] = useState(search?.value ?? "");

  useEffect(() => { setTerm(search?.value ?? ""); }, [search?.value]);
  useEffect(() => {
    if (!search || term === search.value) return;
    const t = setTimeout(() => search.onChange(term), 350);
    return () => clearTimeout(t);
  }, [term]); // eslint-disable-line react-hooks/exhaustive-deps

  const cols: ColumnDef<T, any>[] = selectable // eslint-disable-line @typescript-eslint/no-explicit-any
    ? [{ id: "_select", enableSorting: false, header: ({ table }) => <input type="checkbox" aria-label="Select all rows" className="accent-primary" checked={table.getIsAllRowsSelected()} onChange={table.getToggleAllRowsSelectedHandler()} />, cell: ({ row }) => <input type="checkbox" aria-label="Select row" className="accent-primary" checked={row.getIsSelected()} onChange={row.getToggleSelectedHandler()} /> }, ...columns]
    : columns;

  const table = useReactTable({
    data, columns: cols, state: { sorting, rowSelection: selection }, getRowId: getRowId ? (r) => getRowId(r) : undefined,
    onSortingChange: setSorting, onRowSelectionChange: setSelection, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), enableRowSelection: !!selectable,
  });
  useEffect(() => { onSelectionChange?.(table.getSelectedRowModel().rows.map((r) => r.original)); }, [selection]); // eslint-disable-line react-hooks/exhaustive-deps

  const colCount = cols.length + (renderExpanded ? 1 : 0);
  return (
    <div className="card overflow-hidden">
      {(search || toolbar) && (
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-100 p-3">
          {search && (
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden />
              <input aria-label="Search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder={search.placeholder ?? "Search…"} className="h-10 w-full rounded-lg border border-zinc-300 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30" />
            </div>
          )}
          {toolbar}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {renderExpanded && <th className="w-8" />}
                {hg.headers.map((h) => {
                  const sorted = h.column.getIsSorted();
                  return (
                    <th key={h.id} className="whitespace-nowrap px-4 py-3" aria-sort={sorted ? (sorted === "asc" ? "ascending" : "descending") : undefined}>
                      {h.isPlaceholder ? null : h.column.getCanSort() ? (
                        <button type="button" onClick={h.column.getToggleSortingHandler()} className="inline-flex items-center gap-1 uppercase hover:text-secondary">
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {sorted === "asc" ? <ArrowUp className="h-3 w-3" /> : sorted === "desc" ? <ArrowDown className="h-3 w-3" /> : null}
                        </button>
                      ) : flexRender(h.column.columnDef.header, h.getContext())}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {loading ? Array.from({ length: skeletonRows }, (_, i) => (
              <tr key={i} aria-hidden>{Array.from({ length: colCount }, (_, j) => <td key={j} className="px-4 py-3"><div className="h-4 animate-pulse rounded bg-zinc-100" style={{ width: `${50 + ((i * 7 + j * 13) % 45)}%` }} /></td>)}</tr>
            )) : error ? (
              <tr><td colSpan={colCount}><EmptyState icon={Inbox} heading="Couldn't load data" subtext={error} /></td></tr>
            ) : table.getRowModel().rows.length === 0 ? (
              <tr><td colSpan={colCount}><EmptyState icon={Inbox} heading={emptyTitle} subtext={emptyText} /></td></tr>
            ) : table.getRowModel().rows.map((row) => (
              <Fragment key={row.id}>
                <tr className={cn("hover:bg-zinc-50/70", row.getIsSelected() && "bg-primary/5")}>
                  {renderExpanded && <td className="pl-3"><button type="button" aria-label="Toggle details" aria-expanded={expanded === row.id} onClick={() => setExpanded(expanded === row.id ? null : row.id)} className="rounded p-1 hover:bg-zinc-100"><ChevronRight className={cn("h-4 w-4 transition-transform", expanded === row.id && "rotate-90")} /></button></td>}
                  {row.getVisibleCells().map((c) => <td key={c.id} className="px-4 py-3 align-middle text-zinc-700">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}
                </tr>
                {renderExpanded && expanded === row.id && <tr><td colSpan={colCount} className="bg-zinc-50 px-6 py-4">{renderExpanded(row.original)}</td></tr>}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {pagination && pagination.total > 0 && (
        <div className="flex items-center justify-between border-t border-zinc-100 px-4 py-3 text-sm text-zinc-500">
          <span>{pagination.total} total · page {pagination.page} of {pagination.totalPages}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" aria-label="Previous page" disabled={pagination.page <= 1 || loading} onClick={() => pagination.onPageChange(pagination.page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="outline" size="sm" aria-label="Next page" disabled={pagination.page >= pagination.totalPages || loading} onClick={() => pagination.onPageChange(pagination.page + 1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
      )}
    </div>
  );
}
