import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM primitives. Stored format: `enc:{iv_b64}:{tag_b64}:{cipher_b64}`.
 * A fresh 12-byte IV is generated for every encryption; the GCM tag is 16 bytes.
 */
export const ENC_PREFIX = "enc:";
export const MASK_DOTS = "••••••••";
const KEY_RE = /^[0-9a-f]{64}$/i;

let cached: { raw: string; key: Buffer } | null = null;

export function loadKey(raw = process.env.APP_ENCRYPTION_KEY): Buffer {
  if (!raw || !KEY_RE.test(raw)) throw new Error("APP_ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)");
  if (cached?.raw === raw) return cached.key;
  cached = { raw, key: Buffer.from(raw, "hex") };
  return cached.key;
}

export const isEncrypted = (v: unknown): v is string => typeof v === "string" && v.startsWith(ENC_PREFIX);

export function encryptValue(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", loadKey(), iv, { authTagLength: 16 });
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `${ENC_PREFIX}${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${enc.toString("base64")}`;
}

/** Non-`enc:` values are legacy plaintext and returned unchanged. Throws if an `enc:` value is corrupt/tampered. */
export function decryptValue(stored: string): string {
  if (!isEncrypted(stored)) return stored;
  const [iv, tag, data] = stored.slice(ENC_PREFIX.length).split(":");
  if (!iv || !tag || data === undefined) throw new Error("Malformed encrypted value");
  const d = createDecipheriv("aes-256-gcm", loadKey(), Buffer.from(iv, "base64"), { authTagLength: 16 });
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}

/** "••••••••" + last 4 characters of the decrypted value; a longer mask when it can't be decrypted. */
export function maskValue(stored: string | null | undefined): string {
  if (!stored) return "";
  try {
    const plain = decryptValue(stored);
    return `${MASK_DOTS}${plain.slice(-4)}`;
  } catch {
    return "••••••••••••";
  }
}

/** Mask for a value that is already decrypted in memory (never send the plain value over HTTP). */
export const maskPlain = (plain: string | null | undefined): string => (plain ? `${MASK_DOTS}${plain.slice(-4)}` : "");
