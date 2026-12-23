import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { type PaymentMethodCode, type Prisma, PrismaClient } from "@nutropact/database";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { CHECKOUT_METHODS, configSchemaFor } from "./method-config";
import type { UpdatePaymentMethodDto } from "./dto/checkout.dto";

const toJson = (v: unknown) => v as Prisma.InputJsonValue;
const WALLET_NOT_PRIMARY = "NutroPact Cash is used on top of a payment method (a checkbox at checkout), so it can't be the primary method";

/** Payment method rows: CRUD with the "exactly one enabled primary" rule kept inside a transaction. */
@Injectable()
export class PaymentMethodsService {
  constructor(private readonly prisma: PrismaClient, private readonly audit: SecurityAuditService) {}

  list() {
    return this.prisma.paymentMethodConfig.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }], include: { iconMedia: true } });
  }

  private async get(code: PaymentMethodCode) {
    const row = await this.prisma.paymentMethodConfig.findUnique({ where: { code } });
    if (!row) throw new NotFoundException("Payment method not found");
    return row;
  }

  async update(code: PaymentMethodCode, dto: UpdatePaymentMethodDto, adminId: string) {
    const current = await this.get(code);
    if (dto.isEnabled && !CHECKOUT_METHODS.includes(code) && code !== "WALLET") throw new BadRequestException(`${code} can't be enabled yet: checkout does not support it`);
    if (dto.isPrimary && code === "WALLET") throw new BadRequestException(WALLET_NOT_PRIMARY);
    let config: unknown = undefined;
    if (dto.config !== undefined) {
      const r = configSchemaFor(code).safeParse({ ...(current.config as object), ...dto.config });
      if (!r.success) throw new BadRequestException(`Invalid ${code} settings: ${r.error.issues.map((i) => `${i.path.join(".") || "config"}: ${i.message}`).join("; ")}`);
      config = r.data;
    }
    const min = dto.minOrderPaise !== undefined ? dto.minOrderPaise : current.minOrderPaise;
    const max = dto.maxOrderPaise !== undefined ? dto.maxOrderPaise : current.maxOrderPaise;
    if (min !== null && max !== null && min > max) throw new BadRequestException("Minimum order value can't be above the maximum");

    const saved = await this.prisma.$transaction(async (tx) => {
      const { config: _c, isPrimary, ...rest } = dto;
      const row = await tx.paymentMethodConfig.update({ where: { code }, data: { ...rest, ...(config !== undefined ? { config: toJson(config) } : {}) } });
      if (isPrimary) await this.makePrimary(tx, code);
      await this.ensureInvariant(tx);
      return row;
    });
    this.audit.log("PAYMENT_METHOD_UPDATE", { actor: adminId, actorType: "admin", metadata: { code, fields: Object.keys(dto) } });
    return saved;
  }

  async setPrimary(code: PaymentMethodCode, adminId: string) {
    if (code === "WALLET") throw new BadRequestException(WALLET_NOT_PRIMARY);
    const row = await this.get(code);
    if (!row.isEnabled) throw new BadRequestException("Enable the method before making it primary");
    await this.prisma.$transaction(async (tx) => { await this.makePrimary(tx, code); await this.ensureInvariant(tx); });
    this.audit.log("PAYMENT_METHOD_PRIMARY", { actor: adminId, actorType: "admin", metadata: { code } });
    return this.list();
  }

  async reorder(codes: PaymentMethodCode[], adminId: string) {
    const all = await this.prisma.paymentMethodConfig.findMany({ select: { code: true } });
    if (new Set(codes).size !== codes.length || codes.length !== all.length || !all.every((r) => codes.includes(r.code))) {
      throw new BadRequestException("Send every payment method exactly once");
    }
    await this.prisma.$transaction(codes.map((code, sortOrder) => this.prisma.paymentMethodConfig.update({ where: { code }, data: { sortOrder } })));
    this.audit.log("PAYMENT_METHOD_REORDER", { actor: adminId, actorType: "admin", metadata: { codes } });
    return this.list();
  }

  private async makePrimary(tx: Prisma.TransactionClient, code: PaymentMethodCode) {
    await tx.paymentMethodConfig.updateMany({ where: { code: { not: code } }, data: { isPrimary: false } });
    await tx.paymentMethodConfig.update({ where: { code }, data: { isPrimary: true } });
  }

  /**
   * At least one checkout method must stay enabled, and exactly one enabled method is primary: a disabled primary hands over to
   * the first enabled method by sort order.
   */
  private async ensureInvariant(tx: Prisma.TransactionClient) {
    const rows = await tx.paymentMethodConfig.findMany({ orderBy: { sortOrder: "asc" } });
    const enabled = rows.filter((r) => r.isEnabled && CHECKOUT_METHODS.includes(r.code));
    if (!enabled.length) throw new BadRequestException("At least one payment method must stay enabled");
    const primaries = rows.filter((r) => r.isPrimary && r.isEnabled && CHECKOUT_METHODS.includes(r.code));
    if (primaries.length === 1 && rows.filter((r) => r.isPrimary).length === 1) return;
    const keep = primaries[0] ?? enabled[0]!;
    await tx.paymentMethodConfig.updateMany({ where: { code: { not: keep.code } }, data: { isPrimary: false } });
    await tx.paymentMethodConfig.update({ where: { code: keep.code }, data: { isPrimary: true } });
  }
}
