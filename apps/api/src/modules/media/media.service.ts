import { Injectable, BadRequestException, NotFoundException } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bull";
import { Queue } from "bull";
import { Prisma, PrismaClient, MediaKind, MediaSource } from "@nutropact/database";
import type { UpdateMediaMetaDto } from "./dto/media-meta.dto";
import { CloudinaryService } from "../uploads/cloudinary.service";
import { safeFetch } from "../../common/security/ssrf.guard";
import { sniff } from "../uploads/file-sniff";

export interface MediaVariant { w: number; url: string; format: string }

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly cloudinary: CloudinaryService,
    @InjectQueue("media-processing") private readonly queue: Queue,
  ) {}

  async upload(
    buffer: Buffer,
    originalName: string,
    mimeType: string,
    sizeBytes: number,
    uploadedBy: string | undefined,
  ) {
    // Magic-byte validation — never trust the client-supplied MIME type
    const sniffed = sniff(buffer);
    if (!sniffed) throw new BadRequestException("Unsupported file type");
    const kind = sniffed.kind === "video" ? MediaKind.VIDEO : MediaKind.IMAGE;
    const folder = kind === MediaKind.IMAGE ? "media/images" : "media/videos";

    const maxBytes = kind === MediaKind.IMAGE ? 10 * 1024 * 1024 : 100 * 1024 * 1024;
    if (sizeBytes > maxBytes) throw new BadRequestException(`File too large (max ${maxBytes / 1024 / 1024} MB)`);

    // Upload original to Cloudinary
    const uploaded = await this.cloudinary.uploadToFolder(buffer, folder, kind === MediaKind.IMAGE ? "image" : "video");

    // Create Media record first (variants generated async)
    const media = await this.prisma.media.create({
      data: {
        kind,
        source: MediaSource.UPLOAD,
        url: uploaded.url,
        storageKey: uploaded.publicId,
        mimeType: sniffed.mime,
        width: uploaded.width ?? null,
        height: uploaded.height ?? null,
        sizeBytes,
        uploadedBy: uploadedBy ?? null,
      },
    });

    // Queue async processing for images — pass only mediaId, processor fetches the original
    if (kind === MediaKind.IMAGE) {
      await this.queue.add("process-image", { mediaId: media.id });
    }

    return media;
  }

  async linkExternal(url: string, alt: string | undefined, uploadedBy: string | undefined) {
    // SSRF-safe HEAD request to validate content-type
    const res = await safeFetch(url, { method: "HEAD", timeoutMs: 5000 });
    if (!res.ok) throw new BadRequestException(`Remote URL returned ${res.status}`);
    const contentType = res.headers.get("content-type") ?? "";

    const kind = contentType.startsWith("video/") ? MediaKind.VIDEO : MediaKind.IMAGE;
    if (!contentType.startsWith("image/") && !contentType.startsWith("video/")) {
      throw new BadRequestException(`URL content-type "${contentType}" is not an image or video`);
    }

    const media = await this.prisma.media.create({
      data: {
        kind,
        source: MediaSource.EXTERNAL,
        url,
        mimeType: (contentType.split(";")[0] ?? contentType).trim(),
        alt: alt ?? null,
        uploadedBy: uploadedBy ?? null,
      },
    });
    return media;
  }

  async list(page = 1, pageSize = 48, kind?: MediaKind, q?: string) {
    const term = q?.trim();
    const where = {
      ...(kind ? { kind } : {}),
      ...(term ? { OR: [
        { alt: { contains: term, mode: "insensitive" as const } },
        { url: { contains: term, mode: "insensitive" as const } },
        { mimeType: { contains: term, mode: "insensitive" as const } },
        { storageKey: { contains: term, mode: "insensitive" as const } },
      ] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.media.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.media.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async findById(id: string) {
    const media = await this.prisma.media.findUnique({ where: { id } });
    if (!media) throw new NotFoundException("Media not found");
    return media;
  }

  async updateMeta(id: string, dto: UpdateMediaMetaDto) {
    await this.findById(id);
    // Explicit whitelist: only these columns are ever editable through this endpoint.
    const data: Prisma.MediaUpdateInput = {};
    if (dto.alt !== undefined) data.alt = dto.alt || null;
    if (dto.focalX !== undefined) data.focalX = dto.focalX;
    if (dto.focalY !== undefined) data.focalY = dto.focalY;
    if (dto.posterUrl !== undefined) data.posterUrl = dto.posterUrl || null;
    if (dto.playback !== undefined) data.playback = dto.playback === null ? Prisma.DbNull : { autoplay: dto.playback.autoplay, loop: dto.playback.loop, muted: dto.playback.muted };
    return this.prisma.media.update({ where: { id }, data });
  }

  async delete(id: string) {
    const media = await this.prisma.media.findUnique({ where: { id } });
    if (!media) throw new NotFoundException("Media not found");

    // In-use check — refuse deletion if any entity still references this record
    const [bannerImage, bannerMobile, bannerTablet, category, productImg] = await Promise.all([
      this.prisma.banner.count({ where: { imageMediaId: id } }),
      this.prisma.banner.count({ where: { mobileImageMediaId: id } }),
      this.prisma.banner.count({ where: { tabletImageMediaId: id } }),
      this.prisma.productCategory.count({ where: { imageMediaId: id } }),
      this.prisma.productImage.count({ where: { mediaId: id } }),
    ]);
    // Blocks reference media by id inside JSON, so there is no FK to enforce this — search the JSON text instead.
    const pattern = `%"${id}"%`;
    const [sectionRows, templateRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM "ProductSection" WHERE blocks::text LIKE ${pattern}`,
      this.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM "SectionTemplate" WHERE blocks::text LIKE ${pattern}`,
    ]);
    const blockRefs = Number(sectionRows[0]?.n ?? 0) + Number(templateRows[0]?.n ?? 0);
    if (bannerImage + bannerMobile + bannerTablet + category + productImg + blockRefs > 0) {
      throw new BadRequestException("Media is still in use and cannot be deleted. Remove the reference first.");
    }

    // Delete from Cloudinary if it was uploaded
    if (media.storageKey && media.source === MediaSource.UPLOAD) {
      try {
        await this.cloudinary.delete(media.storageKey, media.kind === MediaKind.IMAGE ? "image" : "video");
      } catch {
        // non-fatal: carry on
      }
    }

    await this.prisma.media.delete({ where: { id } });
    return { deleted: true };
  }
}
