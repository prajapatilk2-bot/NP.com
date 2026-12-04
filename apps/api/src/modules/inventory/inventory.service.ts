import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { toJson } from "../../common/utils/json.util";
import type { AdjustStockDto, CreateWarehouseDto, InventoryQueryDto, UpdateWarehouseDto } from "./dto/inventory.dto";

export type Db = PrismaClient | Prisma.TransactionClient;

export class InsufficientStockError extends ConflictException {
  constructor(public readonly variantId: string, public readonly requested: number, public readonly available: number) {
    super({ message: `Insufficient stock for variant ${variantId}`, code: "INSUFFICIENT_STOCK", variantId, requested, available });
  }
}

/**
 * Stock model: Inventory.quantity = physical units, reservedQuantity = held for unpaid orders.
 * available = quantity - reservedQuantity.
 * NOTE: the schema has no reservation ledger, so releases/commits are applied greedily across
 * warehouse rows. Exact for single-warehouse setups; multi-warehouse allocation per order is a TODO.
 */
@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  constructor(private readonly prisma: PrismaClient) {}

  // ── internal API (used by cart / orders / payments) ─────────────────────

  async getAvailable(variantId: string, db: Db = this.prisma): Promise<number> {
    const agg = await db.$queryRaw<{ available: bigint | null }[]>`
      SELECT COALESCE(SUM("quantity" - "reservedQuantity"), 0) AS available FROM "Inventory" WHERE "variantId" = ${variantId}`;
    return Number(agg[0]?.available ?? 0);
  }

  async checkStock(variantId: string, qty: number, db: Db = this.prisma): Promise<boolean> {
    return (await this.getAvailable(variantId, db)) >= qty;
  }

  /** Atomically reserves stock (row-level conditional UPDATEs). Throws InsufficientStockError. Pass a tx to roll back with an order. */
  async reserveStock(variantId: string, qty: number, orderId: string, db: Db = this.prisma): Promise<void> {
    if (qty <= 0) throw new BadRequestException("Quantity must be positive");
    const rows = await db.inventory.findMany({ where: { variantId, warehouse: { isActive: true } }, orderBy: { quantity: "desc" } });
    let remaining = qty;
    for (const row of rows) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, Math.max(0, row.quantity - row.reservedQuantity));
      if (take <= 0) continue;
      const updated = await db.$executeRaw`
        UPDATE "Inventory" SET "reservedQuantity" = "reservedQuantity" + ${take}, "updatedAt" = NOW()
        WHERE "id" = ${row.id} AND "quantity" - "reservedQuantity" >= ${take}`;
      if (updated === 1) remaining -= take; // lost a race for this row → fall through to the next one
    }
    if (remaining > 0) throw new InsufficientStockError(variantId, qty, qty - remaining);
    this.logger.debug(`Reserved ${qty} × ${variantId} for order ${orderId}`);
  }

  /** Returns reserved units to available (order cancelled before payment capture). */
  async releaseStock(variantId: string, qty: number, db: Db = this.prisma): Promise<void> {
    await this.drainReserved(variantId, qty, false, db);
  }

  /** Converts a reservation into a real deduction: quantity and reservedQuantity both drop. */
  async commitReservation(variantId: string, qty: number, db: Db = this.prisma): Promise<void> {
    await this.drainReserved(variantId, qty, true, db);
  }

  /** Puts previously committed units back on the shelf (paid order cancelled). */
  async restock(variantId: string, qty: number, db: Db = this.prisma): Promise<void> {
    const row = await db.inventory.findFirst({ where: { variantId, warehouse: { isActive: true } }, orderBy: { quantity: "desc" } });
    if (!row) {
      this.logger.warn(`restock: no inventory row for variant ${variantId}; ${qty} units not restored`);
      return;
    }
    await db.inventory.update({ where: { id: row.id }, data: { quantity: { increment: qty } } });
  }

  private async drainReserved(variantId: string, qty: number, deductQuantity: boolean, db: Db) {
    let remaining = qty;
    const rows = await db.inventory.findMany({ where: { variantId, reservedQuantity: { gt: 0 } }, orderBy: { reservedQuantity: "desc" } });
    for (const row of rows) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, row.reservedQuantity);
      const n = deductQuantity
        ? await db.$executeRaw`UPDATE "Inventory" SET "reservedQuantity" = "reservedQuantity" - ${take}, "quantity" = "quantity" - ${take}, "updatedAt" = NOW() WHERE "id" = ${row.id} AND "reservedQuantity" >= ${take} AND "quantity" >= ${take}`
        : await db.$executeRaw`UPDATE "Inventory" SET "reservedQuantity" = "reservedQuantity" - ${take}, "updatedAt" = NOW() WHERE "id" = ${row.id} AND "reservedQuantity" >= ${take}`;
      if (n === 1) remaining -= take;
    }
    if (remaining > 0) this.logger.warn(`${deductQuantity ? "commit" : "release"}: ${remaining} of ${qty} units for ${variantId} had no matching reservation`);
  }

  // ── admin ───────────────────────────────────────────────────────────────

  async list(q: InventoryQueryDto) {
    if (q.lowStock) return this.lowStock(q, q.warehouseId);
    const where: Prisma.InventoryWhereInput = {
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.search
        ? { variant: { OR: [{ name: { contains: q.search, mode: "insensitive" } }, { sku: { contains: q.search, mode: "insensitive" } }, { product: { name: { contains: q.search, mode: "insensitive" } } }] } }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.inventory.findMany({
        where, ...skipTake(q), orderBy: { updatedAt: "desc" },
        include: { warehouse: { select: { id: true, name: true } }, variant: { select: { id: true, sku: true, name: true, lowStockThreshold: true, product: { select: { id: true, name: true, slug: true } } } } },
      }),
      this.prisma.inventory.count({ where }),
    ]);
    return paginated(rows.map((r) => ({ ...r, available: r.quantity - r.reservedQuantity })), total, q);
  }

  /** Variants whose total available stock is strictly below their lowStockThreshold. */
  async lowStock(q: InventoryQueryDto, warehouseId?: string) {
    const { skip, take } = skipTake(q);
    const wh = warehouseId ? Prisma.sql`AND i."warehouseId" = ${warehouseId}` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<{ variantId: string; sku: string; variantName: string; productId: string; productName: string; lowStockThreshold: number; available: number }[]>`
      SELECT v."id" AS "variantId", v."sku", v."name" AS "variantName", p."id" AS "productId", p."name" AS "productName",
             v."lowStockThreshold", COALESCE(SUM(i."quantity" - i."reservedQuantity"), 0)::int AS available
      FROM "ProductVariant" v
      JOIN "Product" p ON p."id" = v."productId"
      LEFT JOIN "Inventory" i ON i."variantId" = v."id" ${wh}
      WHERE v."isActive" = true AND p."isActive" = true
      GROUP BY v."id", p."id"
      HAVING COALESCE(SUM(i."quantity" - i."reservedQuantity"), 0) < v."lowStockThreshold"
      ORDER BY available ASC, v."sku" ASC
      LIMIT ${take} OFFSET ${skip}`;
    const count = await this.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM (
        SELECT v."id" FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
        LEFT JOIN "Inventory" i ON i."variantId" = v."id" ${wh}
        WHERE v."isActive" = true AND p."isActive" = true
        GROUP BY v."id" HAVING COALESCE(SUM(i."quantity" - i."reservedQuantity"), 0) < v."lowStockThreshold"
      ) t`;
    return paginated(rows, Number(count[0]?.n ?? 0), q);
  }

  async adjust(variantId: string, dto: AdjustStockDto, adminId: string) {
    const [variant, warehouse] = await Promise.all([
      this.prisma.productVariant.findUnique({ where: { id: variantId }, select: { id: true } }),
      this.prisma.warehouse.findUnique({ where: { id: dto.warehouseId }, select: { id: true } }),
    ]);
    if (!variant) throw new NotFoundException("Variant not found");
    if (!warehouse) throw new NotFoundException("Warehouse not found");

    return this.prisma.$transaction(async (tx) => {
      await tx.inventory.upsert({
        where: { variantId_warehouseId: { variantId, warehouseId: dto.warehouseId } },
        create: { variantId, warehouseId: dto.warehouseId, quantity: 0 },
        update: {},
      });
      // Conditional update: never drops below what is reserved (or below zero).
      const n = await tx.$executeRaw`
        UPDATE "Inventory" SET "quantity" = "quantity" + ${dto.adjustment}, "updatedAt" = NOW()
        WHERE "variantId" = ${variantId} AND "warehouseId" = ${dto.warehouseId} AND "quantity" + ${dto.adjustment} >= "reservedQuantity"`;
      if (n !== 1) throw new ConflictException("Adjustment would take stock below the reserved quantity (or below zero)");
      const row = await tx.inventory.findUniqueOrThrow({ where: { variantId_warehouseId: { variantId, warehouseId: dto.warehouseId } } });
      await tx.auditLog.create({
        data: { adminUserId: adminId, action: "INVENTORY_ADJUST", entity: "Inventory", entityId: row.id, after: toJson({ adjustment: dto.adjustment, reason: dto.reason, quantity: row.quantity }) },
      });
      return { ...row, available: row.quantity - row.reservedQuantity };
    });
  }

  // ── warehouses ──────────────────────────────────────────────────────────

  listWarehouses() {
    return this.prisma.warehouse.findMany({ orderBy: { createdAt: "asc" } });
  }

  createWarehouse(dto: CreateWarehouseDto) {
    return this.prisma.warehouse.create({ data: { name: dto.name, address: toJson(dto.address ?? {}), isActive: dto.isActive ?? true } });
  }

  updateWarehouse(id: string, dto: UpdateWarehouseDto) {
    return this.prisma.warehouse.update({
      where: { id },
      data: { name: dto.name, isActive: dto.isActive, ...(dto.address ? { address: toJson(dto.address) } : {}) },
    });
  }
}
