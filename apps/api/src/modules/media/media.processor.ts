import { Process, Processor } from "@nestjs/bull";
import { Logger } from "@nestjs/common";
import { Job } from "bull";
import { PrismaClient } from "@nutropact/database";
import { CloudinaryService } from "../uploads/cloudinary.service";
import { safeFetch } from "../../common/security/ssrf.guard";

interface ProcessImageJob { mediaId: string }
interface Variant { w: number; url: string; format: string }

const WIDTHS = [320, 640, 960, 1280, 1920];

@Processor("media-processing")
export class MediaProcessor {
  private readonly log = new Logger(MediaProcessor.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly cloudinary: CloudinaryService,
  ) {}

  @Process("process-image")
  async processImage(job: Job<ProcessImageJob>) {
    const { mediaId } = job.data;
    try {
      const media = await this.prisma.media.findUnique({ where: { id: mediaId } });
      if (!media) { this.log.warn(`Media ${mediaId} not found, skipping`); return; }

      // Fetch original from Cloudinary — avoids passing large buffers through Redis
      const res = await safeFetch(media.url, { timeoutMs: 30000 });
      if (!res.ok) throw new Error(`Failed to fetch original: ${res.status}`);
      const arrayBuf = await res.arrayBuffer();
      const raw = Buffer.from(arrayBuf);

      // Dynamically import sharp so we don't crash if it's missing
      const sharp = (await import("sharp")).default;

      // Auto-rotate, strip EXIF
      const img = sharp(raw).rotate();
      const meta = await img.metadata();

      // Generate blurDataUrl (8×8 JPEG placeholder)
      const blurBuf = await img.clone().resize(8, 8, { fit: "inside" }).jpeg({ quality: 20 }).toBuffer();
      const blurDataUrl = `data:image/jpeg;base64,${blurBuf.toString("base64")}`;

      // Generate variants at each width
      const variants: Variant[] = [];
      for (const w of WIDTHS) {
        if (meta.width && meta.width < w) continue; // skip upsizing
        const avifBuf = await img.clone().resize(w, undefined, { fit: "inside", withoutEnlargement: true }).avif({ quality: 60 }).toBuffer();
        const webpBuf = await img.clone().resize(w, undefined, { fit: "inside", withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
        const [avif, webp] = await Promise.all([
          this.cloudinary.uploadToFolder(avifBuf, "media/variants", "image"),
          this.cloudinary.uploadToFolder(webpBuf, "media/variants", "image"),
        ]);
        variants.push({ w, url: avif.url, format: "avif" });
        variants.push({ w, url: webp.url, format: "webp" });
      }

      await this.prisma.media.update({
        where: { id: mediaId },
        data: { blurDataUrl, variants: variants as object[], width: meta.width ?? null, height: meta.height ?? null },
      });
      this.log.log(`Processed image variants for media ${mediaId}`);
    } catch (err) {
      this.log.error(`Failed to process image ${mediaId}: ${(err as Error).message}`);
      // Don't rethrow — original upload is already usable
    }
  }
}
