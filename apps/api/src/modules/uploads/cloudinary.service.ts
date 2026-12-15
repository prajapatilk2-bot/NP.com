import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { v2 as cloudinary } from "cloudinary";
import { IntegrationConfigService } from "../integrations/integration-config.service";

export const UPLOAD_FOLDERS = ["products", "testimonials", "blog", "avatars", "branding", "blocks"] as const;
export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];
export type UploadKind = "image" | "video";
export type UploadResult = { url: string; publicId: string; resourceType: UploadKind; bytes: number; width?: number; height?: number };

/** Reads Cloudinary credentials in priority order: DB settings → environment variables. */
async function getCredentials(cfg: IntegrationConfigService): Promise<{ cloud: string; key: string; secret: string }> {
  let all: Record<string, string> = {};
  try { all = await cfg.all(); } catch { /* fall through to env */ }
  return {
    cloud: (all["integration.cloudinary_cloud_name"] ?? "").trim() || (process.env.CLOUDINARY_CLOUD_NAME ?? "").trim(),
    key:   (all["integration.cloudinary_api_key"]    ?? "").trim() || (process.env.CLOUDINARY_API_KEY    ?? "").trim(),
    secret:(all["integration.cloudinary_api_secret"] ?? "").trim() || (process.env.CLOUDINARY_API_SECRET ?? "").trim(),
  };
}

@Injectable()
export class CloudinaryService {
  constructor(private readonly integrationConfig: IntegrationConfigService) {}

  async isConfigured(): Promise<boolean> {
    const c = await getCredentials(this.integrationConfig);
    return !!(c.cloud && c.key && c.secret);
  }

  private async init(): Promise<void> {
    const c = await getCredentials(this.integrationConfig);
    if (!c.cloud || !c.key || !c.secret) {
      throw new ServiceUnavailableException(
        "Media uploads are not configured. Add Cloudinary credentials under Admin → Integrations → Cloudinary (or set CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET).",
      );
    }
    // Signed uploads: the SDK signs every request with the API secret; no unsigned presets are used.
    cloudinary.config({ cloud_name: c.cloud, api_key: c.key, api_secret: c.secret, secure: true });
  }

  /** Streams the in-memory buffer to Cloudinary (signed) and returns the HTTPS URL. Nothing is written to local disk. */
  async upload(buffer: Buffer, folder: UploadFolder, kind: UploadKind): Promise<UploadResult> {
    return this.uploadToFolder(buffer, folder, kind);
  }

  /** Same as upload() but accepts any folder string (for media module). */
  async uploadToFolder(buffer: Buffer, folder: string, kind: UploadKind): Promise<UploadResult> {
    await this.init();
    return new Promise<UploadResult>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder, resource_type: kind, overwrite: false, unique_filename: true, use_filename: false },
        (err, res) => {
          if (err || !res) return reject(err ?? new Error("Cloudinary upload failed"));
          resolve({ url: res.secure_url, publicId: res.public_id, resourceType: kind, bytes: res.bytes, width: res.width, height: res.height });
        },
      );
      stream.end(buffer);
    });
  }

  /** Deletes an asset from Cloudinary by public ID. */
  async delete(publicId: string, kind: UploadKind): Promise<void> {
    await this.init();
    await cloudinary.uploader.destroy(publicId, { resource_type: kind });
  }
}
