import { BASE, refreshSession, type ApiResult, fail, ok } from "./client";
import { getToken } from "@/lib/token";

export type UploadFolder = "products" | "testimonials" | "blog" | "avatars" | "branding" | "blocks";
export interface UploadedFile { url: string; publicId: string; resourceType: "image" | "video"; bytes: number; width?: number; height?: number }

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const VIDEO_TYPES = ["video/mp4", "video/webm"];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

/** Client-side pre-check (the API re-validates by magic bytes). Returns an error message or null. */
export const ICO_TYPES = ["image/x-icon", "image/vnd.microsoft.icon"];
export function validateFile(file: File, kind: "image" | "video", opts: { maxBytes?: number; extraTypes?: string[] } = {}): string | null {
  const allowed = [...(kind === "image" ? IMAGE_TYPES : VIDEO_TYPES), ...(opts.extraTypes ?? [])];
  if (!allowed.includes(file.type)) return kind === "image" ? `Only ${opts.extraTypes?.length ? "ICO, " : ""}JPG, PNG or WebP images are accepted.` : "Only MP4 or WebM videos are accepted.";
  const max = opts.maxBytes ?? (kind === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES);
  if (file.size > max) return max < 1024 * 1024 ? `File is too large (max ${Math.round(max / 1024)} KB).` : `File is too large (max ${max / 1024 / 1024} MB).`;
  return null;
}

function send(folder: UploadFolder, file: File, onProgress?: (pct: number) => void): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE}/admin/uploads/${folder}`);
    const token = getToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("Accept", "application/json");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => { let body: unknown = null; try { body = JSON.parse(xhr.responseText); } catch { /* non-JSON */ } resolve({ status: xhr.status, body }); };
    xhr.onerror = () => resolve({ status: 0, body: null });
    const fd = new FormData(); fd.append("file", file);
    xhr.send(fd);
  });
}

/** Never throws. Uploads to POST /admin/uploads/:folder (multipart field "file") with progress; retries once after a token refresh. */
export async function uploadFile(folder: UploadFolder, file: File, onProgress?: (pct: number) => void): Promise<ApiResult<UploadedFile>> {
  let r = await send(folder, file, onProgress);
  if (r.status === 401 && (await refreshSession())) r = await send(folder, file, onProgress);
  if (r.status === 201 || r.status === 200) return ok(r.body as UploadedFile);
  if (r.status === 0) return fail(0, "Network error. Check your connection.");
  const err = (r.body as { error?: { message?: string | string[] } } | null)?.error;
  const msg = Array.isArray(err?.message) ? err?.message.join(", ") : err?.message;
  if (r.status === 503) return fail(503, "Uploads are not configured on the server yet. Paste a URL under “Advanced” instead.");
  if (r.status === 413) return fail(413, "File is too large.");
  if (r.status === 401) return fail(401, "Session expired. Sign in again.");
  return fail(r.status, msg ?? "Upload failed");
}
