import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaClient, TestimonialSource, TestimonialStatus, TestimonialType } from "@nutropact/database";
import { parse } from "csv-parse/sync";
import { clean, safeUrl } from "./testimonial-input";
import { TestimonialsRotationService } from "./testimonials-rotation.service";
import { deriveVideoThumbnail } from "./video.util";

export const CSV_TEMPLATE_HEADER = "name,rating,text,date,location,avatar_url,video_url,image_url_1,image_url_2,product_name,handle";
export const CSV_TEMPLATE = `${CSV_TEMPLATE_HEADER}\n"Rahul S.",5,"Best creatine I have tried!",2024-01-15,"Mumbai","","","","","NutroPact Creatine","@rahul_fit"\n`;
const MAX_ROWS = 2000;
const MAX_BYTES = 1_000_000;

export interface CsvRowError { row: number; reason: string }
export interface ParsedRow {
  row: number; name: string; rating: number; text: string | null; date: Date | null; location: string | null; avatarUrl: string | null;
  videoUrl: string | null; imageUrls: string[]; productName: string | null; handle: string | null; type: TestimonialType;
}
export interface CsvImportResult { imported: number; skipped: number; errors: CsvRowError[]; preview: boolean }

/** Accepts ISO (2024-01-15[T…]) or DD/MM/YYYY. Returns null for anything else. */
export function parseDate(raw: string): Date | null {
  const s = raw.trim();
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const [day, mon, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const d = new Date(Date.UTC(year, mon - 1, day));
    return d.getUTCDate() === day && d.getUTCMonth() === mon - 1 ? d : null;
  }
  if (/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(s)) { const d = new Date(s); return Number.isNaN(d.getTime()) ? null : d; }
  return null;
}

@Injectable()
export class TestimonialsCsvService {
  constructor(private readonly prisma: PrismaClient, private readonly rotation: TestimonialsRotationService) {}

  template() { return CSV_TEMPLATE; }

  /** Parses + validates. Rows with problems are reported, never thrown. */
  parseCsv(text: string, ctx: { actor?: string; ip?: string } = {}): { rows: ParsedRow[]; errors: CsvRowError[]; total: number } {
    if (!text || !text.trim()) throw new BadRequestException("CSV is empty");
    if (Buffer.byteLength(text) > MAX_BYTES) throw new BadRequestException("CSV is too large (max 1 MB)");
    let records: Record<string, string>[];
    try {
      records = parse(text, { columns: (h: string[]) => h.map((x) => x.trim().toLowerCase()), skip_empty_lines: true, relax_column_count: true, bom: true, trim: true });
    } catch (e) { throw new BadRequestException(`Could not parse CSV: ${(e as Error).message.slice(0, 160)}`); }
    if (records.length === 0) throw new BadRequestException("CSV has no data rows");
    if (records.length > MAX_ROWS) throw new BadRequestException(`CSV has too many rows (max ${MAX_ROWS})`);
    const header = Object.keys(records[0] ?? {});
    if (!header.includes("name") || !header.includes("rating")) throw new BadRequestException("CSV must have 'name' and 'rating' columns");
    const imgCols = header.filter((h) => /^image_url(_\d+)?$/.test(h));

    const rows: ParsedRow[] = []; const errors: CsvRowError[] = [];
    records.forEach((rec, i) => {
      const row = i + 2; // 1 = header
      const bad = (reason: string) => { errors.push({ row, reason }); };
      const name = clean(rec.name, 120);
      if (!name) return bad("Missing name");
      const ratingRaw = (rec.rating ?? "").trim();
      const rating = Number(ratingRaw);
      if (!/^\d+$/.test(ratingRaw) || rating < 1 || rating > 5) return bad("Rating must be an integer from 1 to 5");
      let date: Date | null = null;
      if (rec.date) { date = parseDate(rec.date); if (!date) return bad("Invalid date (use YYYY-MM-DD or DD/MM/YYYY)"); }
      try {
        const avatarUrl = safeUrl(rec.avatar_url, ctx);
        const videoUrl = safeUrl(rec.video_url, ctx);
        const imageUrls = imgCols.map((c) => safeUrl(rec[c], ctx)).filter((u): u is string => !!u);
        const text = clean(rec.text, 5000);
        if (!text && !videoUrl && imageUrls.length === 0) return bad("Row has no text, image or video");
        const type = videoUrl ? TestimonialType.VIDEO : imageUrls.length ? (text ? TestimonialType.MIXED : TestimonialType.IMAGE) : TestimonialType.WRITTEN;
        rows.push({ row, name, rating, text, date, location: clean(rec.location, 120), avatarUrl, videoUrl, imageUrls, productName: clean(rec.product_name, 200), handle: clean(rec.handle, 120), type });
      } catch (e) { bad((e as Error).message.includes("private") ? "URL not allowed (private or reserved address)" : "Invalid URL"); }
    });
    return { rows, errors, total: records.length };
  }

  async preview(text: string, ctx = {}) {
    const p = this.parseCsv(text, ctx);
    return {
      preview: true, total: p.total, valid: p.rows.length, errors: p.errors,
      rows: p.rows.slice(0, 10).map((r) => ({ row: r.row, name: r.name, rating: r.rating, type: r.type, text: r.text ? r.text.slice(0, 120) : "", hasVideo: !!r.videoUrl, hasImages: r.imageUrls.length > 0, productName: r.productName })),
    };
  }

  async import(text: string, ctx: { actor?: string; ip?: string } = {}): Promise<CsvImportResult> {
    const p = this.parseCsv(text, ctx);
    const names = [...new Set(p.rows.map((r) => r.productName?.toLowerCase()).filter((n): n is string => !!n))];
    const products = names.length ? await this.prisma.product.findMany({ select: { id: true, name: true } }) : [];
    const byName = new Map(products.map((x) => [x.name.toLowerCase(), x.id]));
    let imported = 0;
    for (const r of p.rows) {
      await this.prisma.testimonial.create({
        data: {
          type: r.type, source: TestimonialSource.CSV_IMPORT, status: TestimonialStatus.PENDING, // never auto-published
          customerName: r.name, customerHandle: r.handle, customerLocation: r.location, customerAvatarUrl: r.avatarUrl, rating: r.rating, body: r.text,
          imageUrls: r.imageUrls, videoUrl: r.videoUrl, videoThumbnailUrl: r.videoUrl ? await deriveVideoThumbnail(r.videoUrl) : null,
          productId: r.productName ? byName.get(r.productName.toLowerCase()) ?? null : null,
          ...(r.date ? { createdAt: r.date } : {}),
        },
      });
      imported++;
    }
    if (imported) await this.rotation.invalidateCache();
    return { imported, skipped: p.total - imported, errors: p.errors, preview: false };
  }
}
