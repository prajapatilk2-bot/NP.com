"use client";

import { Download } from "lucide-react";
import { Button } from "./Button";

type Col<T> = { header: string; value: (row: T) => string | number | null | undefined };

/** CSV of the rows currently loaded in the table (client-side). Cells are quoted and spreadsheet-formula-guarded. */
export function ExportButton<T>({ rows, columns, filename }: { rows: T[]; columns: Col<T>[]; filename: string }) {
  const esc = (v: string | number | null | undefined) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // CSV/formula injection guard
    return `"${s.replace(/"/g, '""')}"`;
  };
  const download = () => {
    const csv = [columns.map((c) => esc(c.header)).join(","), ...rows.map((r) => columns.map((c) => esc(c.value(r))).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${filename}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };
  return <Button variant="outline" onClick={download} disabled={rows.length === 0}><Download className="h-4 w-4" aria-hidden /> Export CSV</Button>;
}
