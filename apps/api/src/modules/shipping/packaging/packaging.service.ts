import { Injectable } from "@nestjs/common";
import { PackagingMaterial, PrismaClient } from "@nutropact/database";
import { BinPackingService, PackItem } from "./bin-packing.service";

export interface BoxChoice {
  box: PackagingMaterial | null;
  /** false = nothing fits (largest box returned for staff to decide) or no boxes at all. */
  fits: boolean;
  inStock: boolean;
  /** Names of products without dimensions/weight → manual packaging. */
  missing: string[];
  items: PackItem[];
}

@Injectable()
export class PackagingService {
  constructor(private readonly prisma: PrismaClient, private readonly packer: BinPackingService) {}

  /**
   * 1. Load each product's dimensions + weight. 2. Any missing → box null, `missing` lists them (manual packaging).
   * 3. Bin-pack → smallest fitting box (stock reported separately so the pipeline can hold + alert instead of failing).
   * 4. Nothing fits → the largest active box with fits=false.
   */
  async findBestBox(lines: { productId: string; quantity: number }[]): Promise<BoxChoice> {
    const ids = [...new Set(lines.map((l) => l.productId))];
    const products = await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, lengthCm: true, widthCm: true, heightCm: true, weightGrams: true } });
    const byId = new Map(products.map((p) => [p.id, p]));
    const missing: string[] = [];
    const items: PackItem[] = [];
    for (const l of lines) {
      const p = byId.get(l.productId);
      if (!p || !p.lengthCm || !p.widthCm || !p.heightCm || !p.weightGrams) { missing.push(p?.name ?? l.productId); continue; }
      items.push({ lengthCm: p.lengthCm, widthCm: p.widthCm, heightCm: p.heightCm, weightGrams: p.weightGrams, quantity: l.quantity });
    }
    if (missing.length) return { box: null, fits: false, inStock: false, missing: [...new Set(missing)], items };

    const boxes = await this.prisma.packagingMaterial.findMany({ where: { isActive: true } });
    const best = this.packer.solve(items, boxes);
    if (best) return { box: best, fits: true, inStock: best.stock > 0, missing: [], items };
    const largest = [...boxes].sort((a, b) => b.lengthCm * b.widthCm * b.heightCm - a.lengthCm * a.widthCm * a.heightCm)[0] ?? null;
    return { box: largest, fits: false, inStock: !!largest && largest.stock > 0, missing: [], items };
  }

  /** Σ(quantity × product weight) + packaging tare. */
  calculateTotalWeight(items: { quantity: number; weightGrams: number }[], packaging: { weightGrams: number } | null): number {
    return items.reduce((s, i) => s + i.quantity * i.weightGrams, 0) + (packaging?.weightGrams ?? 0);
  }
}
