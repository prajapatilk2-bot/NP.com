import { apiFetch } from "./client";

export type TestimonialType = "WRITTEN" | "IMAGE" | "VIDEO" | "MIXED";
export type TestimonialSource = "MANUAL" | "GOOGLE" | "CSV_IMPORT" | "PRODUCT_REVIEW";
export interface Testimonial {
  id: string; type: TestimonialType; source: TestimonialSource;
  customerName: string; customerHandle: string | null; customerLocation: string | null; customerAvatarUrl: string | null;
  rating: number; title: string | null; body: string | null; imageUrls: string[]; videoUrl: string | null; videoThumbnailUrl: string | null;
  product: { id: string; name: string; slug: string } | null;
}
export interface TestimonialSummary { average: number; total: number }

/** Never rejects; any failure is an empty list (the section then renders nothing). */
export async function getHomepageTestimonials(signal?: AbortSignal): Promise<Testimonial[]> {
  const r = await apiFetch<Testimonial[]>("/testimonials/homepage", { cache: "no-store", signal });
  return Array.isArray(r.data) ? r.data : [];
}
export async function getTestimonialSummary(signal?: AbortSignal): Promise<TestimonialSummary | null> {
  const r = await apiFetch<TestimonialSummary>("/testimonials/summary", { cache: "no-store", signal });
  return r.data ?? null;
}
