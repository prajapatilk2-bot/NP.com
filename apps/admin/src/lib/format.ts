import { format, isValid } from "date-fns";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
export const toNumber = (v: string | number | null | undefined) => (v == null || v === "" ? 0 : Number(v) || 0);
export const formatINR = (v: string | number | null | undefined) => inr.format(toNumber(v));
export const formatDate = (iso: string | Date | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return isValid(d) ? format(d, "dd MMM yyyy") : "—";
};
export const formatDateTime = (iso: string | Date | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return isValid(d) ? format(d, "dd MMM yyyy, HH:mm") : "—";
};
export const statusLabel = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
export const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);
export const fullName = (p?: { firstName?: string | null; lastName?: string | null } | null) => (p ? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() : "");
/** datetime-local value (YYYY-MM-DDTHH:mm) ⇄ ISO */
export const toLocalInput = (iso?: string | null) => (iso && isValid(new Date(iso)) ? format(new Date(iso), "yyyy-MM-dd'T'HH:mm") : "");
export const fromLocalInput = (v?: string) => (v ? new Date(v).toISOString() : undefined);
