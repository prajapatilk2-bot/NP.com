import type { LucideIcon } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import { cn } from "@/lib/cn";

interface Props { icon: LucideIcon; label: string; value: string | number; change?: number | null; spark?: number[]; loading?: boolean }

export function StatCard({ icon: Icon, label, value, change, spark, loading }: Props) {
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" aria-hidden /></div>
        {change != null && <span className={cn("text-xs font-semibold", change >= 0 ? "text-success" : "text-error")}>{change >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(1)}%</span>}
      </div>
      <p className="mt-3 text-sm text-zinc-500">{label}</p>
      {loading ? <div className="mt-1 h-8 w-24 animate-pulse rounded bg-zinc-100" /> : <p className="font-display text-2xl font-extrabold text-secondary">{value}</p>}
      {spark && spark.length > 1 && (
        <div className="mt-2 h-10" aria-hidden>
          <ResponsiveContainer width="100%" height="100%"><AreaChart data={spark.map((v, i) => ({ i, v }))}><Area type="monotone" dataKey="v" stroke="#FF6B00" fill="#FF6B0022" strokeWidth={2} isAnimationActive={false} /></AreaChart></ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
