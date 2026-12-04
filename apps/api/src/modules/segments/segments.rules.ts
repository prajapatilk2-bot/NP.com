import { BadRequestException } from "@nestjs/common";

export const OPERATORS = ["gt", "lt", "gte", "lte", "eq"] as const;
export type CompareOp = (typeof OPERATORS)[number];

export type SegmentCondition =
  | { type: "total_orders" | "lifetime_value" | "days_since_last_order"; operator: CompareOp; value: number }
  | { type: "product_viewed"; productId: string; withinDays?: number }
  | { type: "product_purchased"; productId: string }
  | { type: "category_purchased"; categoryId: string }
  | { type: "has_abandoned_cart" }
  | { type: "is_new_customer" }
  | { type: "marketing_consent" | "whatsapp_consent"; value: boolean };

export interface SegmentGroup { operator: "AND" | "OR"; conditions: (SegmentCondition | SegmentGroup)[] }

const MAX_PER_GROUP = 20;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isGroup = (v: Record<string, unknown>) => "conditions" in v || "operator" in v && (v.operator === "AND" || v.operator === "OR");

const bad = (msg: string): never => { throw new BadRequestException(`Invalid segment rules: ${msg}`); };

function checkCondition(c: Record<string, unknown>, where: string) {
  const str = (k: string) => (typeof c[k] === "string" && (c[k] as string).trim() ? undefined : bad(`${where}: "${k}" is required`));
  switch (c.type) {
    case "total_orders": case "lifetime_value": case "days_since_last_order":
      if (!(OPERATORS as readonly unknown[]).includes(c.operator)) bad(`${where}: operator must be one of ${OPERATORS.join(", ")}`);
      if (typeof c.value !== "number" || !Number.isFinite(c.value) || c.value < 0) bad(`${where}: value must be a non-negative number`);
      break;
    case "product_viewed":
      str("productId");
      if (c.withinDays !== undefined && (typeof c.withinDays !== "number" || !Number.isInteger(c.withinDays) || c.withinDays < 1 || c.withinDays > 3650)) bad(`${where}: withinDays must be a whole number of days`);
      break;
    case "product_purchased": str("productId"); break;
    case "category_purchased": str("categoryId"); break;
    case "has_abandoned_cart": case "is_new_customer": break;
    case "marketing_consent": case "whatsapp_consent":
      if (typeof c.value !== "boolean") bad(`${where}: value must be true or false`);
      break;
    default: bad(`${where}: unknown condition type "${String(c.type)}"`);
  }
}

/** Root group → conditions or ONE level of nested groups. Throws 400 with a precise message. */
export function validateRules(rules: unknown, depth = 0, where = "rules"): asserts rules is SegmentGroup {
  if (!isObj(rules)) return bad(`${where} must be an object`);
  if (rules.operator !== "AND" && rules.operator !== "OR") bad(`${where}.operator must be "AND" or "OR"`);
  if (!Array.isArray(rules.conditions) || rules.conditions.length === 0) bad(`${where}.conditions must be a non-empty list`);
  const list = rules.conditions as unknown[];
  if (list.length > MAX_PER_GROUP) bad(`${where} has more than ${MAX_PER_GROUP} conditions`);
  list.forEach((c, i) => {
    const w = `${where}.conditions[${i}]`;
    if (!isObj(c)) return bad(`${w} must be an object`);
    if (isGroup(c)) {
      if (depth >= 1) bad(`${w}: groups can only be nested one level deep`);
      validateRules(c, depth + 1, w);
    } else checkCondition(c, w);
  });
}

export const isGroupNode = (n: SegmentCondition | SegmentGroup): n is SegmentGroup => "conditions" in n;

const OP_TEXT: Record<CompareOp, string> = { gt: "more than", lt: "fewer than", gte: "at least", lte: "at most", eq: "exactly" };
export const compare = (a: number, op: CompareOp, b: number) => (op === "gt" ? a > b : op === "lt" ? a < b : op === "gte" ? a >= b : op === "lte" ? a <= b : a === b);
export { OP_TEXT };
