import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { PrismaClient, TestimonialSource, TestimonialStatus, TestimonialType } from "@nutropact/database";
import { createHash } from "node:crypto";
import { safeFetch } from "../../common/security/ssrf.guard";
import { IntegrationConfigService } from "../integrations/integration-config.service";
import { clean, safeUrl } from "./testimonial-input";
import { TestimonialsRotationService } from "./testimonials-rotation.service";

export const GOOGLE_LIMIT_NOTE = "Google Places API returns up to 5 most relevant reviews (a Google API limit). For more, export from Google Business Profile and use CSV import.";
const NOT_CONFIGURED = "Google Places API key and Place ID not configured. Add them in Settings → Integrations → Google.";

interface GoogleReview { author_name?: string; author_url?: string; profile_photo_url?: string; rating?: number; text?: string; time?: number }
export interface ImportResult { imported: number; skipped: number; reason: string | null; note: string; preview?: boolean }
export interface GooglePreviewRow { reviewer: string; rating: number; text: string; date: string | null; willImport: boolean; reason: string | null }

const fingerprint = (r: GoogleReview) => createHash("sha256").update(`${r.author_name ?? ""}${r.time ?? ""}`).digest("hex");

@Injectable()
export class TestimonialsGoogleService {
  private readonly logger = new Logger("Testimonials");
  constructor(private readonly prisma: PrismaClient, private readonly config: IntegrationConfigService, private readonly rotation: TestimonialsRotationService) {}

  /** Test/dev hook: GOOGLE_PLACES_BASE_URL is honoured only outside production. */
  private base() {
    const o = process.env.NODE_ENV !== "production" ? process.env.GOOGLE_PLACES_BASE_URL : undefined;
    return (o && /^https?:\/\//.test(o) ? o : "https://maps.googleapis.com").replace(/\/$/, "");
  }

  private async credentials() {
    const v = await this.config.all(true);
    const apiKey = v["integration.google_places_api_key"], placeId = v["integration.google_place_id"];
    if (!apiKey || !placeId) throw new BadRequestException(NOT_CONFIGURED);
    return { apiKey, placeId };
  }

  private async call(fields: string) {
    const { apiKey, placeId } = await this.credentials();
    const url = `${this.base()}/maps/api/place/details/json?place_id=${encodeURIComponent(placeId)}&fields=${encodeURIComponent(fields)}&key=${encodeURIComponent(apiKey)}&language=en`;
    let res: Response;
    try { res = await safeFetch(url, { timeoutMs: 10_000 }); }
    catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException("Could not reach the Google Places API");
    }
    if (!res.ok) throw new BadRequestException(`Google Places API returned HTTP ${res.status}`);
    const j = (await res.json().catch(() => null)) as { status?: string; error_message?: string; result?: { name?: string; rating?: number; user_ratings_total?: number; reviews?: GoogleReview[] } } | null;
    if (!j) throw new BadRequestException("Google Places API returned an unreadable response");
    if (j.status && j.status !== "OK") {
      // Never echo anything that could contain the key.
      const msg = String(j.error_message ?? "").split(apiKey).join("[key]").slice(0, 200);
      this.logger.warn(`Google Places status ${j.status}`);
      throw new BadRequestException(`Google Places API error: ${j.status}${msg ? ` — ${msg}` : ""}`);
    }
    return j.result ?? {};
  }

  /** "Test Connection": place name + rating only. */
  async test() {
    const r = await this.call("name,rating,user_ratings_total");
    return { ok: true, name: r.name ?? null, rating: r.rating ?? null, totalRatings: r.user_ratings_total ?? null };
  }

  private async plan() {
    const r = await this.call("name,rating,reviews,user_ratings_total");
    const { minRating } = await this.rotation.settings();
    const reviews = (r.reviews ?? []).slice(0, 5);
    const seen = new Set<string>();
    const rows = [] as Array<{ review: GoogleReview; fp: string; willImport: boolean; reason: string | null }>;
    const existing = new Set((await this.prisma.testimonial.findMany({ where: { source: TestimonialSource.GOOGLE, sourceId: { in: reviews.map(fingerprint) } }, select: { sourceId: true } })).map((t) => t.sourceId));
    for (const review of reviews) {
      const fp = fingerprint(review);
      let reason: string | null = null;
      if (!review.author_name || typeof review.rating !== "number") reason = "incomplete review";
      else if (existing.has(fp) || seen.has(fp)) reason = "already imported";
      else if (review.rating < minRating) reason = `below minimum rating (${minRating}★)`;
      seen.add(fp);
      rows.push({ review, fp, willImport: reason === null, reason });
    }
    return rows;
  }

  async preview(): Promise<{ preview: true; note: string; rows: GooglePreviewRow[]; wouldImport: number }> {
    const rows = await this.plan();
    return {
      preview: true, note: GOOGLE_LIMIT_NOTE, wouldImport: rows.filter((r) => r.willImport).length,
      rows: rows.map((r) => ({
        reviewer: clean(r.review.author_name, 120) ?? "Google user", rating: r.review.rating ?? 0, text: (clean(r.review.text, 400) ?? ""),
        date: r.review.time ? new Date(r.review.time * 1000).toISOString() : null, willImport: r.willImport, reason: r.reason,
      })),
    };
  }

  /** Always creates PENDING — an admin approves (bulk-approve makes that one click). */
  async importFromGoogle(ctx: { actor?: string; ip?: string } = {}): Promise<ImportResult> {
    const rows = await this.plan();
    let imported = 0;
    const reasons = new Map<string, number>();
    for (const r of rows) {
      if (!r.willImport) { reasons.set(r.reason!, (reasons.get(r.reason!) ?? 0) + 1); continue; }
      const name = clean(r.review.author_name, 120);
      if (!name) continue;
      let avatar: string | null = null, source: string | null = null;
      try { avatar = safeUrl(r.review.profile_photo_url, ctx); } catch { avatar = null; }
      try { source = safeUrl(r.review.author_url, ctx); } catch { source = null; }
      await this.prisma.testimonial.create({
        data: {
          type: TestimonialType.WRITTEN, source: TestimonialSource.GOOGLE, status: TestimonialStatus.PENDING,
          customerName: name, customerAvatarUrl: avatar, rating: r.review.rating!, body: clean(r.review.text, 5000),
          sourceId: r.fp, sourceUrl: source, customerHandle: "Google Review",
          ...(r.review.time ? { createdAt: new Date(r.review.time * 1000) } : {}),
        },
      });
      imported++;
    }
    const skipped = rows.length - imported;
    const reason = skipped ? [...reasons].map(([k, n]) => `${n} ${k}`).join(", ") : null;
    if (imported) await this.rotation.invalidateCache();
    return { imported, skipped, reason, note: GOOGLE_LIMIT_NOTE };
  }
}
