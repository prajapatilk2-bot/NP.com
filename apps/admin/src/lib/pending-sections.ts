import { createSection, type UpsertSectionInput } from "@/lib/api/product-sections";

/** A section built before its product exists. `key` is a local id only. */
export interface PendingSection { key: string; input: UpsertSectionInput }

const storageKey = (productId: string) => `np-pending-sections:${productId}`;

export function loadPending(productId: string): PendingSection[] {
  try {
    const raw = window.sessionStorage.getItem(storageKey(productId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as PendingSection[]) : [];
  } catch { return []; }
}

export function savePending(productId: string, list: PendingSection[]): void {
  try {
    if (list.length) window.sessionStorage.setItem(storageKey(productId), JSON.stringify(list));
    else window.sessionStorage.removeItem(storageKey(productId));
  } catch { /* storage full or disabled: form state still holds the data */ }
}

export const clearPending = (productId: string) => savePending(productId, []);

/**
 * Create each pending section on the saved product, in order. Sections that fail are returned (and parked in storage under
 * the product id) so nothing the admin typed is lost; the edit page offers to retry them.
 */
export async function flushPending(productId: string, list: PendingSection[]): Promise<{ failed: PendingSection[] }> {
  const failed: PendingSection[] = [];
  for (const [i, p] of list.entries()) {
    try { await createSection(productId, { ...p.input, sortOrder: i }); }
    catch { failed.push(p); }
  }
  savePending(productId, failed);
  return { failed };
}
