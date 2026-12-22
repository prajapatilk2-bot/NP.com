import { BASE, refreshSession, type ApiResult, fail, ok } from "./client";
import { getToken } from "@/lib/token";

export type MediaKind = "IMAGE" | "VIDEO";
export type MediaSource = "UPLOAD" | "EXTERNAL";

export interface MediaPlayback { autoplay: boolean; loop: boolean; muted: boolean }

export interface MediaVariant { w: number; url: string; format: string }

export interface Media {
  id: string;
  kind: MediaKind;
  source: MediaSource;
  url: string;
  storageKey?: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
  sizeBytes?: number | null;
  blurDataUrl?: string | null;
  posterUrl?: string | null;
  variants?: MediaVariant[] | null;
  alt?: string | null;
  focalX?: number | null;
  focalY?: number | null;
  playback?: MediaPlayback | null;
  uploadedBy?: string | null;
  createdAt: string;
}

export interface MediaListResponse { items: Media[]; total: number; page: number; pageSize: number }

function auth(): Record<string, string> {
  const t = getToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
}

function sendUpload(file: File, onProgress?: (pct: number) => void): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE}/admin/media/upload`);
    const t = getToken();
    if (t) xhr.setRequestHeader("Authorization", `Bearer ${t}`);
    xhr.setRequestHeader("Accept", "application/json");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => { let body: unknown = null; try { body = JSON.parse(xhr.responseText); } catch { /* non-JSON */ } resolve({ status: xhr.status, body }); };
    xhr.onerror = () => resolve({ status: 0, body: null });
    const fd = new FormData(); fd.append("file", file);
    xhr.send(fd);
  });
}

export async function uploadMedia(file: File, onProgress?: (pct: number) => void): Promise<ApiResult<Media>> {
  let r = await sendUpload(file, onProgress);
  if (r.status === 401 && (await refreshSession())) r = await sendUpload(file, onProgress);
  if (r.status === 201 || r.status === 200) return ok(r.body as Media);
  if (r.status === 0) return fail(0, "Network error");
  const err = (r.body as { message?: string | string[] } | null);
  const msg = Array.isArray(err?.message) ? err?.message.join(", ") : err?.message;
  return fail(r.status, msg ?? "Upload failed");
}

export async function linkMedia(url: string, alt?: string): Promise<ApiResult<Media>> {
  const res = await fetch(`${BASE}/admin/media/link`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json", ...auth() },
    body: JSON.stringify({ url, alt }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return ok(body as Media);
  const msg = Array.isArray(body?.message) ? body.message.join(", ") : body?.message;
  return fail(res.status, msg ?? "Link failed");
}

export async function getMedia(id: string): Promise<ApiResult<Media>> {
  const res = await fetch(`${BASE}/admin/media/${encodeURIComponent(id)}`, { headers: { "Accept": "application/json", ...auth() } });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return ok(body as Media);
  return fail(res.status, "Media not found");
}

export async function listMedia(page = 1, pageSize = 48, kind?: MediaKind, q?: string): Promise<ApiResult<MediaListResponse>> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (kind) params.set("kind", kind);
  if (q?.trim()) params.set("q", q.trim());
  const res = await fetch(`${BASE}/admin/media?${params}`, { headers: { "Accept": "application/json", ...auth() } });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return ok(body as MediaListResponse);
  return fail(res.status, "Failed to load media");
}

export interface MediaMetaInput { alt?: string; focalX?: number; focalY?: number; posterUrl?: string; playback?: MediaPlayback | null }

export async function updateMediaMeta(id: string, data: MediaMetaInput): Promise<ApiResult<Media>> {
  const res = await fetch(`${BASE}/admin/media/${id}/meta`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json", ...auth() },
    body: JSON.stringify(data),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return ok(body as Media);
  return fail(res.status, "Failed to update");
}

export async function deleteMedia(id: string): Promise<ApiResult<{ deleted: boolean }>> {
  const res = await fetch(`${BASE}/admin/media/${id}`, { method: "DELETE", headers: { "Accept": "application/json", ...auth() } });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return ok(body as { deleted: boolean });
  return fail(res.status, "Failed to delete");
}
