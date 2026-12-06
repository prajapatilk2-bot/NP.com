import { Injectable } from "@nestjs/common";
import type { PackagingMaterial } from "@nutropact/database";

export interface PackItem { lengthCm: number; widthCm: number; heightCm: number; weightGrams: number; quantity: number }

type Dims = [number, number, number];
const sortDesc = (d: Dims): Dims => [...d].sort((a, b) => b - a) as Dims;

@Injectable()
export class BinPackingService {
  /** Candidate bounding boxes for the whole load under three simple layouts. Each item is laid on its largest face (l ≥ w ≥ h). */
  layouts(items: PackItem[]): Dims[] {
    const units = items.flatMap((i) => Array.from({ length: Math.max(0, i.quantity) }, () => sortDesc([i.lengthCm, i.widthCm, i.heightCm])));
    if (!units.length) return [];
    const max = (k: 0 | 1 | 2) => Math.max(...units.map((u) => u[k]));
    const sum = (k: 0 | 1 | 2) => units.reduce((s, u) => s + u[k], 0);
    return [
      [max(0), max(1), sum(2)], // stacked in a column: sum heights, max length/width
      [sum(0), max(1), max(2)], // side by side along the length
      [max(0), sum(1), max(2)], // side by side along the width
    ];
  }

  fits(items: PackItem[], box: Pick<PackagingMaterial, "lengthCm" | "widthCm" | "heightCm" | "maxWeightGrams">): boolean {
    const weight = items.reduce((s, i) => s + i.weightGrams * i.quantity, 0);
    if (weight > box.maxWeightGrams) return false;
    const b = sortDesc([box.lengthCm, box.widthCm, box.heightCm]);
    // The whole bundle may be rotated, so compare sorted dimensions.
    return this.layouts(items).some((l) => { const p = sortDesc(l); return p[0] <= b[0] && p[1] <= b[1] && p[2] <= b[2]; });
  }

  /** Smallest (by volume) box the load fits in, or null. Stock is NOT considered here. */
  solve(items: PackItem[], boxes: PackagingMaterial[]): PackagingMaterial | null {
    const sorted = [...boxes].sort((a, b) => a.lengthCm * a.widthCm * a.heightCm - b.lengthCm * b.widthCm * b.heightCm);
    return sorted.find((b) => this.fits(items, b)) ?? null;
  }
}
