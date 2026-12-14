import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { v2 as cloudinary } from "cloudinary";

export const UPLOAD_FOLDERS = ["products", "testimonials", "blog", "avatars", "branding"] as const;
export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];
export type UploadKind = "image" | "video";
export type UploadResult = { url: string; publicId: string; resourceType: UploadKind; bytes: number; width?: number; height?: number };

@Injectable()
export class CloudinaryService {
  private configured = false;

  isConfigured(): boolean {
    return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
  }

  private init() {
    if (!this.isConfigured()) throw new ServiceUnavailableException("Media uploads are not configured (set CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET)");
    if (!this.configured) {
      // Signed uploads: the SDK signs every request with the API secret; no unsigned presets are used.
      cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });
      this.configured = true;
    }
  }

  /** Streams the in-memory buffer to Cloudinary (signed) and returns the HTTPS URL. Nothing is written to local disk. */
  upload(buffer: Buffer, folder: UploadFolder, kind: UploadKind): Promise<UploadResult> {
    return this.uploadToFolder(buffer, folder, kind);
  }

  /** Same as upload() but accepts any folder string (for media module). */
  uploadToFolder(buffer: Buffer, folder: string, kind: UploadKind): Promise<UploadResult> {
    this.init();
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
    this.init();
    await cloudinary.uploader.destroy(publicId, { resource_type: kind });
  }
}
