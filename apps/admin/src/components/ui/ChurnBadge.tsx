import { cn } from "@/lib/cn";

/** Churn risk 0-100: 0-33 green, 34-66 amber, 67-100 red. */
export function ChurnBadge({ score }: { score: number | null | undefined }) {
  if (score === null || score === undefined) return <span className="text-zinc-400">—</span>;
  const tone = score <= 33 ? "bg-green-100 text-green-800" : score <= 66 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800";
  const label = score <= 33 ? "Low" : score <= 66 ? "Medium" : "High";
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", tone)} title={`${label} churn risk`}>{Math.round(score)}</span>;
}
