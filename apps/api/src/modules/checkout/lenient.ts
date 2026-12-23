import type { z } from "zod";

/** Parse stored JSON leniently: invalid or missing fields fall back to defaults so a bad save can never break checkout. */
export function lenient<T>(schema: z.ZodType<T>, raw: unknown): T {
  const r = schema.safeParse(raw ?? {});
  if (r.success) return r.data;
  const fallback = schema.parse({});
  // keep every individually valid field
  if (raw && typeof raw === "object") {
    const merged: Record<string, unknown> = { ...(fallback as Record<string, unknown>) };
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const one = schema.safeParse({ ...merged, [k]: v });
      if (one.success) merged[k] = v;
    }
    return schema.parse(merged);
  }
  return fallback;
}

