import { cn } from "@/lib/cn";
import { statusLabel } from "@/lib/format";

const TONES: Record<string, string> = {
  // positive
  PAID: "green", DELIVERED: "green", FULFILLED: "green", CONFIRMED: "green", APPROVED: "green", PUBLISHED: "green", SLEEPING: "blue", REJECTED: "red", PROCESSED: "green", CAPTURED: "green", ACTIVE: "green",
  // in-progress
  PENDING: "amber", PARTIAL_COD_TOKEN_PAID: "blue", PAUSED: "amber", SCHEDULED: "blue", COMPLETED: "green", success: "green", pending: "amber", failed: "red", PROCESSING: "blue", SHIPPED: "blue", PARTIALLY_FULFILLED: "amber", UNFULFILLED: "zinc", PARTIALLY_REFUNDED: "amber",
  // negative
  DRAFT: "zinc", ARCHIVED: "zinc", EXITED: "amber", QUEUED: "amber", SENT: "blue", READ: "green",
  INFO: "blue", WARN: "amber", CRITICAL: "red",
  CANCELLED: "red", FAILED: "red", REFUNDED: "red", RETURNED: "red", INACTIVE: "zinc",
};
const CLASSES: Record<string, string> = {
  green: "bg-success/10 text-green-700", amber: "bg-warning/15 text-amber-700", blue: "bg-blue-100 text-blue-700", red: "bg-error/10 text-red-700", zinc: "bg-zinc-100 text-zinc-600",
};

/** Maps order / payment / fulfillment / generic status strings to a coloured pill. */
export function StatusBadge({ status, label, className }: { status: string; label?: string; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", CLASSES[TONES[status] ?? "zinc"], className)}>{label ?? statusLabel(status)}</span>;
}
