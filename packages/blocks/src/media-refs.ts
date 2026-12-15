/**
 * Media references inside block props. A reference is a string field named `mediaId` or `<prefix>MediaId`
 * (mobileMediaId, posterMediaId, iconMediaId, leftMediaId, …). Its fallback URL lives next to it as
 * `externalUrl` or `<prefix>ExternalUrl`.
 */

export const isMediaIdKey = (key: string): boolean => key === "mediaId" || key.endsWith("MediaId");

export const externalUrlKeyFor = (mediaIdKey: string): string =>
  mediaIdKey === "mediaId" ? "externalUrl" : `${mediaIdKey.slice(0, -"MediaId".length)}ExternalUrl`;

/** Every non-empty media id referenced anywhere in `value`. */
export function collectMediaRefs(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) {
    for (const v of value) collectMediaRefs(v, out);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isMediaIdKey(k) && typeof v === "string") { if (v) out.add(v); }
      else collectMediaRefs(v, out);
    }
  }
  return out;
}

/**
 * Deep-copy `value`, rewriting each media reference. `fn(id, externalUrl)` returns the replacement id, or
 * `undefined` to drop the reference (the sibling externalUrl is kept, so the image still renders).
 */
export function mapMediaRefs<T>(value: T, fn: (id: string, externalUrl: string | undefined) => string | undefined): T {
  if (Array.isArray(value)) return value.map((v) => mapMediaRefs(v, fn)) as unknown as T;
  if (value && typeof value === "object") {
    const src = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src)) {
      if (isMediaIdKey(k) && typeof v === "string") {
        if (!v) continue;
        const urlRaw = src[externalUrlKeyFor(k)];
        const next = fn(v, typeof urlRaw === "string" && urlRaw ? urlRaw : undefined);
        if (next !== undefined) out[k] = next;
      } else out[k] = mapMediaRefs(v, fn);
    }
    return out as T;
  }
  return value;
}
