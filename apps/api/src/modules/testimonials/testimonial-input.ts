import { BadRequestException } from "@nestjs/common";
import { TestimonialType } from "@nutropact/database";
import { stripHtml } from "../../common/security/sanitize.util";
import { validateUrl } from "../../common/security/ssrf.guard";

export const clean = (v: string | null | undefined, max: number): string | null => {
  if (v == null) return null;
  const s = stripHtml(String(v)).trim().slice(0, max);
  return s === "" ? null : s;
};

/** SSRF-checks an external URL (http/https only, no private/reserved hosts). Returns the normalised string. */
export function safeUrl(raw: string | null | undefined, ctx?: { actor?: string; ip?: string }): string | null {
  if (raw == null || String(raw).trim() === "") return null;
  return validateUrl(String(raw).trim(), ctx).toString();
}

export function safeUrls(list: string[] | undefined, ctx?: { actor?: string; ip?: string }): string[] {
  return (list ?? []).map((u) => safeUrl(u, ctx)).filter((u): u is string => !!u);
}

/** A testimonial must carry the content its type promises. */
export function assertTypeContent(type: TestimonialType, c: { body: string | null; imageUrls: string[]; videoUrl: string | null }) {
  const bad = (m: string) => { throw new BadRequestException(m); };
  if (type === TestimonialType.WRITTEN && !c.body) bad("A written testimonial needs text");
  if (type === TestimonialType.IMAGE && c.imageUrls.length === 0) bad("An image testimonial needs at least one image URL");
  if (type === TestimonialType.VIDEO && !c.videoUrl) bad("A video testimonial needs a video URL");
  if (type === TestimonialType.MIXED && (!c.body || c.imageUrls.length === 0)) bad("A mixed testimonial needs text and at least one image URL");
}
