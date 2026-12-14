import { Process, Processor } from "@nestjs/bull";
import { Logger } from "@nestjs/common";
import { Job } from "bull";
import { PrismaClient } from "@nutropact/database";
import { CloudinaryService } from "../uploads/cloudinary.service";

interface ProcessImageJob { mediaId: string; buffer: string }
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
    const { mediaId, buffer: b64 } = job.data;
    try {
      // Dynamically import sharp so we don't crash if it's missing
      const sharp = (await import("sharp")).default;
      const raw = Buffer.from(b64, "base64");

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
