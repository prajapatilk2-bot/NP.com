import { apiFetch, qs, type Paginated } from "./client";

export type CompareOp = "gt" | "lt" | "gte" | "lte" | "eq";
export type Condition =
  | { type: "total_orders" | "lifetime_value" | "days_since_last_order"; operator: CompareOp; value: number }
  | { type: "product_viewed"; productId: string; withinDays?: number }
  | { type: "product_purchased"; productId: string }
  | { type: "category_purchased"; categoryId: string }
  | { type: "has_abandoned_cart" }
  | { type: "is_new_customer" }
  | { type: "marketing_consent" | "whatsapp_consent"; value: boolean };
export interface Group { operator: "AND" | "OR"; conditions: (Condition | Group)[] }
export const isGroup = (n: Condition | Group): n is Group => "conditions" in n;

export interface Evaluation { runId?: string; status: "running" | "completed" | "failed"; added?: number; removed?: number; failed?: number; total?: number; startedAt?: string; finishedAt?: string; error?: string }
export interface Segment { id: string; name: string; description: string | null; rules: Group; isActive: boolean; isAutoManaged?: boolean; memberCount: number; lastSyncAt: string | null; lastEvaluation: Evaluation | null; createdAt: string; updatedAt: string }
export interface SegmentMember { joinedAt: string; customer: { id: string; firstName: string; lastName: string; email: string } }
export interface SegmentInput { name: string; description?: string; rules: Group; isActive?: boolean }
export interface Preview { sampled: number; matched: number; totalCustomers: number; estimated: number; exact: boolean }

export const listSegments = () => apiFetch<Segment[]>("/admin/segments");
export const getSegment = (id: string) => apiFetch<Segment>(`/admin/segments/${id}`);
export const createSegment = (b: SegmentInput) => apiFetch<Segment>("/admin/segments", { method: "POST", body: b });
export const updateSegment = (id: string, b: Partial<SegmentInput>) => apiFetch<Segment>(`/admin/segments/${id}`, { method: "PATCH", body: b });
export const deleteSegment = (id: string) => apiFetch<{ success: boolean }>(`/admin/segments/${id}`, { method: "DELETE" });
export const evaluateSegment = (id: string) => apiFetch<{ runId: string; status: string; total: number }>(`/admin/segments/${id}/evaluate`, { method: "POST" });
export const previewSegment = (rules: Group) => apiFetch<Preview>("/admin/segments/preview", { method: "POST", body: { rules } });
export const getSegmentMembers = (id: string, q: { page?: number; limit?: number } = {}) => apiFetch<Paginated<SegmentMember>>(`/admin/segments/${id}/members${qs({ ...q })}`);

// ── helpers shared by the builder and the read-only summary ──
export const CONDITION_LABELS: Record<Condition["type"], string> = {
  total_orders: "Total orders", lifetime_value: "Lifetime value (₹, delivered orders)", days_since_last_order: "Days since last order",
  product_viewed: "Viewed product", product_purchased: "Purchased product", category_purchased: "Purchased from category",
  has_abandoned_cart: "Has abandoned cart", is_new_customer: "Is new customer (no orders)", marketing_consent: "Marketing consent", whatsapp_consent: "WhatsApp consent",
};
export const OP_LABELS: Record<CompareOp, string> = { gt: "is more than", lt: "is less than", gte: "is at least", lte: "is at most", eq: "is exactly" };

export function newCondition(type: Condition["type"]): Condition {
  switch (type) {
    case "total_orders": case "lifetime_value": case "days_since_last_order": return { type, operator: "gte", value: 1 };
    case "product_viewed": return { type, productId: "" };
    case "product_purchased": return { type, productId: "" };
    case "category_purchased": return { type, categoryId: "" };
    case "marketing_consent": case "whatsapp_consent": return { type, value: true };
    default: return { type } as Condition;
  }
}

/** First problem with a rule set, or null when it is complete enough to send to the API. */
export function rulesProblem(g: Group, depth = 0): string | null {
  if (g.conditions.length === 0) return depth === 0 ? "Add at least one condition." : "A group needs at least one condition.";
  for (const n of g.conditions) {
    if (isGroup(n)) { const p = rulesProblem(n, depth + 1); if (p) return p; continue; }
    if ((n.type === "product_viewed" || n.type === "product_purchased") && !n.productId) return "Choose a product for every product condition.";
    if (n.type === "category_purchased" && !n.categoryId) return "Choose a category for every category condition.";
    if ("operator" in n && (!Number.isFinite(n.value) || n.value < 0)) return "Numeric conditions need a value of 0 or more.";
  }
  return null;
}

export function describeCondition(c: Condition, names: { product: (id: string) => string; category: (id: string) => string }): string {
  switch (c.type) {
    case "total_orders": return `total orders ${OP_LABELS[c.operator]} ${c.value}`;
    case "lifetime_value": return `lifetime value ${OP_LABELS[c.operator]} ₹${c.value}`;
    case "days_since_last_order": return `days since last order ${OP_LABELS[c.operator]} ${c.value}`;
    case "product_viewed": return `viewed “${names.product(c.productId)}”${c.withinDays ? ` in the last ${c.withinDays} days` : ""}`;
    case "product_purchased": return `purchased “${names.product(c.productId)}”`;
    case "category_purchased": return `purchased from “${names.category(c.categoryId)}”`;
    case "has_abandoned_cart": return "has items in a cart and no order in the last 7 days";
    case "is_new_customer": return "has never ordered";
    case "marketing_consent": return c.value ? "has opted in to marketing" : "has not opted in to marketing";
    case "whatsapp_consent": return c.value ? "has opted in to WhatsApp" : "has not opted in to WhatsApp";
  }
}
