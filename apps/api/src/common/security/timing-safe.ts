import { timingSafeEqual as nodeTimingSafeEqual } from "node:crypto";

/** Constant-time string comparison (length check first — lengths are not secret for our token formats). */
export function timingSafeEqual(a: string | Buffer, b: string | Buffer): boolean {
  const x = Buffer.isBuffer(a) ? a : Buffer.from(String(a), "utf8");
  const y = Buffer.isBuffer(b) ? b : Buffer.from(String(b), "utf8");
  if (x.length !== y.length) return false;
  return nodeTimingSafeEqual(x, y);
}
