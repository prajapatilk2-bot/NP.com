import { apiFetch, BASE, qs, type Paginated } from "./client";
import { getToken } from "@/lib/token";

export type TestimonialType = "WRITTEN" | "IMAGE" | "VIDEO" | "MIXED";
export type TestimonialSource = "MANUAL" | "GOOGLE" | "CSV_IMPORT" | "PRODUCT_REVIEW";
export type TestimonialStatus = "PENDING" | "APPROVED" | "REJECTED";
export const TYPE_ICON: Record<TestimonialType, string> = { WRITTEN: "📝", IMAGE: "🖼", VIDEO: "🎥", MIXED: "🖼" };
export const SOURCE_LABEL: Record<TestimonialSource, string> = { MANUAL: "Manual", GOOGLE: "Google", CSV_IMPORT: "CSV", PRODUCT_REVIEW: "Verified Review" };

export interface Testimonial {
  id: string; type: TestimonialType; source: TestimonialSource; status: TestimonialStatus;
  customerName: string; customerHandle: string | null; customerLocation: string | null; customerAvatarUrl: string | null;
  rating: number; title: string | null; body: string | null; imageUrls: string[]; videoUrl: string | null; videoThumbnailUrl: string | null;
  productId: string | null; product?: { id: string; name: string; slug: string } | null;
  featuredOnHomepage: boolean; homepageExpiresAt: string | null; homepagePriority: number; approvedAt: string | null; adminNote: string | null; createdAt: string;
}
export interface TestimonialStats { total: number; pending: number; featured: number; expiringIn24h: number; google: number }
export type TestimonialInput = Partial<Pick<Testimonial, "type" | "customerName" | "customerHandle" | "customerLocation" | "customerAvatarUrl" | "rating" | "title" | "body" | "imageUrls" | "videoUrl" | "videoThumbnailUrl" | "productId" | "adminNote" | "status" | "homepagePriority">>;

export const listTestimonials = (q: { page?: number; limit?: number; status?: string; type?: string; source?: string; search?: string }) =>
  apiFetch<Paginated<Testimonial>>(`/admin/testimonials${qs({ page: q.page, limit: q.limit, status: q.status, type: q.type, source: q.source, q: q.search })}`);
export const getTestimonialStats = () => apiFetch<TestimonialStats>("/admin/testimonials/stats");
export const getTestimonial = (id: string) => apiFetch<Testimonial>(`/admin/testimonials/${id}`);
export const createTestimonial = (b: TestimonialInput) => apiFetch<Testimonial>("/admin/testimonials", { method: "POST", body: b });
export const updateTestimonial = (id: string, b: TestimonialInput) => apiFetch<Testimonial>(`/admin/testimonials/${id}`, { method: "PATCH", body: b });
export const deleteTestimonial = (id: string) => apiFetch<{ deleted: boolean }>(`/admin/testimonials/${id}`, { method: "DELETE" });
export const approveTestimonial = (id: string) => apiFetch<Testimonial>(`/admin/testimonials/${id}/approve`, { method: "PATCH" });
export const rejectTestimonial = (id: string) => apiFetch<Testimonial>(`/admin/testimonials/${id}/reject`, { method: "PATCH" });
export const pinTestimonial = (id: string) => apiFetch<Testimonial>(`/admin/testimonials/${id}/pin`, { method: "PATCH" });
export const unpinTestimonial = (id: string) => apiFetch<Testimonial>(`/admin/testimonials/${id}/unpin`, { method: "PATCH" });
export const bulkApprove = (b: { ids?: string[]; minRating?: number }) => apiFetch<{ approved: number }>("/admin/testimonials/bulk-approve", { method: "POST", body: b });
export const bulkReject = (ids: string[]) => apiFetch<{ rejected: number }>("/admin/testimonials/bulk-reject", { method: "POST", body: { ids } });
export const bulkDelete = (ids: string[]) => apiFetch<{ deleted: number }>("/admin/testimonials/bulk-delete", { method: "POST", body: { ids } });

export interface GooglePreviewRow { reviewer: string; rating: number; text: string; date: string | null; willImport: boolean; reason: string | null }
export interface GooglePreview { preview: true; note: string; wouldImport: number; rows: GooglePreviewRow[] }
export interface GoogleImportResult { imported: number; skipped: number; reason: string | null; note: string }
export const googlePreview = () => apiFetch<GooglePreview>("/admin/testimonials/google-import/preview", { method: "POST" });
export const googleImport = () => apiFetch<GoogleImportResult>("/admin/testimonials/google-import", { method: "POST" });
export const googleTest = () => apiFetch<{ ok: boolean; name: string | null; rating: number | null; totalRatings: number | null }>("/admin/testimonials/google-test", { method: "POST" });

export interface CsvPreview { preview: true; total: number; valid: number; errors: { row: number; reason: string }[]; rows: { row: number; name: string; rating: number; type: TestimonialType; text: string; hasVideo: boolean; hasImages: boolean }[] }
export interface CsvImportResult { imported: number; skipped: number; errors: { row: number; reason: string }[]; preview: boolean }
export const csvPreview = (csvText: string) => apiFetch<CsvPreview>("/admin/testimonials/csv-import/preview", { method: "POST", body: { csvText } });
export const csvImport = (csvText: string) => apiFetch<CsvImportResult>("/admin/testimonials/csv-import", { method: "POST", body: { csvText } });

/** Fetches the template with the admin token and hands it to the browser as a file download. */
export async function downloadCsvTemplate(): Promise<string | null> {
  try {
    const res = await fetch(`${BASE}/admin/testimonials/csv-template`, { headers: { Authorization: `Bearer ${getToken() ?? ""}` }, cache: "no-store" });
    if (!res.ok) return "Could not download the template";
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url; a.download = "testimonials-template.csv"; document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    return null;
  } catch { return "Network error. Check your connection."; }
}
