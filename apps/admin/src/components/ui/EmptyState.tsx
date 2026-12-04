import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({ icon: Icon, heading, subtext, action }: { icon: LucideIcon; heading: string; subtext?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-zinc-100 text-zinc-400"><Icon className="h-7 w-7" aria-hidden /></div>
      <h2 className="font-display text-lg font-bold text-secondary">{heading}</h2>
      {subtext && <p className="mt-1 max-w-sm text-sm text-zinc-500">{subtext}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
