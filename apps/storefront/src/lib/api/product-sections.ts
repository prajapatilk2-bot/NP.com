import type { Block } from "@nutropact/blocks";
import type { MediaData } from "@/types/api";

const PUBLIC_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");
const isBrowser = () => typeof window !== "undefined";
const baseUrl = () => (isBrowser() ? PUBLIC_BASE : (process.env.API_INTERNAL_URL || PUBLIC_BASE).replace(/\/$/, ""));

export interface PublicSection {
  id: string;
  title: string;
  subtitle?: string | null;
  anchorSlug?: string | null;
  sortOrder: number;
  visibleOn: { mobile: boolean; tablet: boolean; desktop: boolean };
  bgColor?: string | null;
  layout: string;
  blocks: Block[];
  /** Media records referenced by blocks, keyed by the mediaId written in the block. */
  media?: Record<string, MediaData>;
}

export async function getProductSections(productId: string): Promise<PublicSection[]> {
  try {
    const res = await fetch(`${baseUrl()}/products/${productId}/sections`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) return [];
    return res.json();
  } catch {
    return [];
  }
}
