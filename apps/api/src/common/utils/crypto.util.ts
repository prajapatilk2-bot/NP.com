import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
export const hmacSha256 = (secret: string, v: string) => createHmac("sha256", secret).update(v).digest("hex");
export const randomToken = (bytes = 48) => randomBytes(bytes).toString("base64url");

export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Never log secrets in full — last 4 characters only. */
export const maskSecret = (v?: string) => (v ? `****${v.slice(-4)}` : "(unset)");
