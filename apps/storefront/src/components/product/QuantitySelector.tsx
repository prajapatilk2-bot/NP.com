"use client";

import { Minus, Plus } from "lucide-react";

interface QuantitySelectorProps {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  size?: "sm" | "md";
}

export function QuantitySelector({ value, onChange, min = 1, max = 10, disabled, size = "md" }: QuantitySelectorProps) {
  const h = size === "sm" ? "h-8" : "h-11";
  const btn = `${h} ${size === "sm" ? "w-8" : "w-11"} inline-flex items-center justify-center text-secondary hover:bg-zinc-100 disabled:opacity-40`;
  return (
    <div className={`inline-flex items-center overflow-hidden rounded-xl border border-zinc-300 ${disabled ? "opacity-60" : ""}`} role="group" aria-label="Quantity">
      <button type="button" className={btn} aria-label="Decrease quantity" disabled={disabled || value <= min} onClick={() => onChange(Math.max(min, value - 1))}><Minus className="h-4 w-4" /></button>
      <span className={`${h} flex min-w-10 items-center justify-center px-2 text-sm font-semibold tabular-nums`} aria-live="polite">{value}</span>
      <button type="button" className={btn} aria-label="Increase quantity" disabled={disabled || value >= max} onClick={() => onChange(Math.min(max, value + 1))}><Plus className="h-4 w-4" /></button>
    </div>
  );
}
