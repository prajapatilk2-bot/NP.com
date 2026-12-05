import { Bot } from "lucide-react";

/** Marks segments rebuilt nightly by the predictive engine — their members and rules cannot be edited by hand. */
export function AutoManagedBadge() {
  return <span title="Rebuilt nightly from RFM scores; members cannot be edited manually" className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700"><Bot className="h-3 w-3" aria-hidden /> Auto-managed</span>;
}
