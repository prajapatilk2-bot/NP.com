import type { UploadKind } from "./cloudinary.service";

/** Detects the real file type from magic bytes (the client-supplied mimetype / extension is never trusted). */
export function sniff(buf: Buffer): { kind: UploadKind; mime: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: "image", mime: "image/jpeg" };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: "image", mime: "image/png" };
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return { kind: "image", mime: "image/x-icon" }; // .ico
  if (buf.subarray(0, 4).toString("ascii") === "GIF8") return { kind: "image", mime: "image/gif" };
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return { kind: "image", mime: "image/webp" };
  if (buf.subarray(4, 8).toString("ascii") === "ftyp") return { kind: "video", mime: "video/mp4" };
  if (buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return { kind: "video", mime: "video/webm" };
  return null;
}
