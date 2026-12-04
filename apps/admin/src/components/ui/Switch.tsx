"use client";

import * as RSwitch from "@radix-ui/react-switch";
import { useId } from "react";
import { cn } from "@/lib/cn";

export function Switch({ checked, onCheckedChange, label, disabled, className }: { checked: boolean; onCheckedChange: (v: boolean) => void; label?: string; disabled?: boolean; className?: string }) {
  const id = useId();
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <RSwitch.Root id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} className="relative h-6 w-11 shrink-0 rounded-full bg-zinc-300 transition-colors data-[state=checked]:bg-primary disabled:opacity-50">
        <RSwitch.Thumb className="block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[22px]" />
      </RSwitch.Root>
      {label && <label htmlFor={id} className="text-sm text-zinc-700">{label}</label>}
    </div>
  );
}
