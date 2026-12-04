"use client";

import { endOfDay, format, startOfDay } from "date-fns";

export interface DateRange { from: string; to: string } // yyyy-MM-dd ("" = open)

/** Two native date inputs. Convert with rangeToIso() when building API queries. */
export function DateRangePicker({ value, onChange }: { value: DateRange; onChange: (v: DateRange) => void }) {
  const cls = "h-10 rounded-lg border border-zinc-300 bg-white px-2 text-sm text-secondary focus:outline-none focus:ring-2 focus:ring-primary/30";
  return (
    <div className="flex items-end gap-2">
      <label className="text-xs font-medium text-zinc-500">From<input type="date" className={`${cls} mt-1 block`} value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} /></label>
      <label className="text-xs font-medium text-zinc-500">To<input type="date" className={`${cls} mt-1 block`} value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} /></label>
    </div>
  );
}

export const emptyRange: DateRange = { from: "", to: "" };
export const rangeToIso = (r: DateRange) => ({
  from: r.from ? startOfDay(new Date(`${r.from}T00:00:00`)).toISOString() : undefined,
  to: r.to ? endOfDay(new Date(`${r.to}T00:00:00`)).toISOString() : undefined,
});
export const todayInput = () => format(new Date(), "yyyy-MM-dd");
