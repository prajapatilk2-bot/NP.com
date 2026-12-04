import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Button } from "./Button";

interface EmptyStateProps {
  icon: LucideIcon;
  heading: string;
  subtext?: string;
  cta?: { label: string; href: string };
}

export function EmptyState({ icon: Icon, heading, subtext, cta }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-zinc-100 text-zinc-400"><Icon className="h-8 w-8" aria-hidden /></div>
      <h2 className="font-display text-xl font-bold text-secondary">{heading}</h2>
      {subtext && <p className="mt-2 max-w-md text-sm text-zinc-500">{subtext}</p>}
      {cta && <Button asChild className="mt-6"><Link href={cta.href}>{cta.label}</Link></Button>}
    </div>
  );
}
