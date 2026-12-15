import type { Block } from "@nutropact/blocks";
import { apiFetch, BASE, unwrap } from "./client";

export interface ProductSection {
  id: string;
  productId: string;
  title: string;
  subtitle?: string | null;
  anchorSlug?: string | null;
  sortOrder: number;
  isVisible: boolean;
  visibleOn: { mobile: boolean; tablet: boolean; desktop: boolean };
  bgColor?: string | null;
  layout: string;
  blocks: Block[];
  draftOf?: string | null;
  publishAt?: string | null;
  unpublishAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SectionTemplate {
  id: string;
  name: string;
  description?: string | null;
  blocks: Block[];
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertSectionInput {
  title: string;
  subtitle?: string;
  anchorSlug?: string;
  sortOrder?: number;
  isVisible?: boolean;
  visibleOn?: { mobile?: boolean; tablet?: boolean; desktop?: boolean };
  bgColor?: string;
  layout?: string;
  blocks?: Block[];
  publishAt?: string;
  unpublishAt?: string;
}

export async function listSections(productId: string): Promise<ProductSection[]> {
  return unwrap(apiFetch<ProductSection[]>(`/admin/products/${productId}/sections`));
}

export async function createSection(productId: string, input: UpsertSectionInput): Promise<ProductSection> {
  return unwrap(apiFetch<ProductSection>(`/admin/products/${productId}/sections`, { method: "POST", body: input }));
}

export async function updateSection(productId: string, sectionId: string, input: UpsertSectionInput): Promise<ProductSection> {
  return unwrap(apiFetch<ProductSection>(`/admin/products/${productId}/sections/${sectionId}`, { method: "PUT", body: input }));
}

export async function deleteSection(productId: string, sectionId: string): Promise<void> {
  return unwrap(apiFetch<void>(`/admin/products/${productId}/sections/${sectionId}`, { method: "DELETE" }));
}

export async function reorderSections(productId: string, ids: string[]): Promise<void> {
  return unwrap(apiFetch<void>(`/admin/products/${productId}/sections/reorder`, { method: "POST", body: { ids } }));
}

export async function saveDraft(productId: string, sectionId: string, input: UpsertSectionInput): Promise<ProductSection> {
  return unwrap(apiFetch<ProductSection>(`/admin/products/${productId}/sections/${sectionId}/draft`, { method: "PUT", body: input }));
}

export async function publishDraft(productId: string, sectionId: string): Promise<ProductSection> {
  return unwrap(apiFetch<ProductSection>(`/admin/products/${productId}/sections/${sectionId}/publish`, { method: "POST" }));
}

export async function copySections(productId: string, input: { fromProductId: string; sectionIds: string[] }): Promise<ProductSection[]> {
  return unwrap(apiFetch<ProductSection[]>(`/admin/products/${productId}/sections/copy`, { method: "POST", body: input }));
}

export async function listTemplates(): Promise<SectionTemplate[]> {
  return unwrap(apiFetch<SectionTemplate[]>(`/admin/section-templates`));
}

export async function createTemplate(input: { name: string; description?: string; blocks: Block[] }): Promise<SectionTemplate> {
  return unwrap(apiFetch<SectionTemplate>(`/admin/section-templates`, { method: "POST", body: input }));
}

export async function deleteTemplate(id: string): Promise<void> {
  return unwrap(apiFetch<void>(`/admin/section-templates/${id}`, { method: "DELETE" }));
}

export async function getSectionPreviewToken(productId: string, sectionId: string): Promise<string> {
  const r = await unwrap(apiFetch<{ token: string }>(`/admin/products/${productId}/sections/${sectionId}/preview-token`));
  return r.token;
}

/** SWR fetcher key for a product's sections */
export const sectionsSWRKey = (productId: string) => `${BASE}/admin/products/${productId}/sections`;
