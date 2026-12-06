import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { PaymentStatus, Prisma, PrismaClient } from "@nutropact/database";
import * as bcrypt from "bcryptjs";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { prehash } from "../../common/security/password-policy";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { BCRYPT_ROUNDS, CUSTOMER_PUBLIC_SELECT } from "../auth/auth.service";
import type { AdminCustomerQueryDto, ChangePasswordDto, CreateAddressDto, UpdateAddressDto, UpdateProfileDto } from "./dto/customer.dto";

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaClient, private readonly audit: SecurityAuditService) {}

  // ── profile ─────────────────────────────────────────────────────────────

  profile(id: string) {
    return this.prisma.customer.findUniqueOrThrow({ where: { id }, select: { ...CUSTOMER_PUBLIC_SELECT, whatsappConsent: true } });
  }

  async updateProfile(id: string, dto: UpdateProfileDto) {
    const current = await this.prisma.customer.findUniqueOrThrow({ where: { id }, select: { phone: true } });
    const phoneChanged = dto.phone !== undefined && dto.phone !== current.phone;
    return this.prisma.customer.update({
      where: { id },
      data: { ...dto, ...(phoneChanged ? { isPhoneVerified: false } : {}) }, // a new number must be re-verified
      select: CUSTOMER_PUBLIC_SELECT,
    });
  }

  async changePassword(id: string, dto: ChangePasswordDto) {
    const c = await this.prisma.customer.findUniqueOrThrow({ where: { id }, select: { passwordHash: true } });
    if (!(await bcrypt.compare(prehash(dto.currentPassword), c.passwordHash))) throw new UnauthorizedException("Current password is incorrect");
    if (dto.currentPassword === dto.newPassword) throw new BadRequestException("New password must differ from the current one");
    const passwordHash = await bcrypt.hash(prehash(dto.newPassword), BCRYPT_ROUNDS);
    await this.prisma.$transaction([
      this.prisma.customer.update({ where: { id }, data: { passwordHash } }),
      this.prisma.customerSession.deleteMany({ where: { customerId: id } }), // sign out other devices
    ]);
    this.audit.log("PASSWORD_CHANGED", { actor: id, actorType: "customer", metadata: { via: "change" } });
    return { message: "Password updated. Please sign in again." };
  }

  // ── addresses ───────────────────────────────────────────────────────────

  listAddresses(customerId: string) {
    return this.prisma.customerAddress.findMany({ where: { customerId }, orderBy: [{ isDefault: "desc" }, { id: "desc" }] });
  }

  async createAddress(customerId: string, dto: CreateAddressDto) {
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.customerAddress.count({ where: { customerId } });
      const makeDefault = dto.isDefault === true || count === 0; // first address is always the default
      if (makeDefault) await tx.customerAddress.updateMany({ where: { customerId, isDefault: true }, data: { isDefault: false } });
      return tx.customerAddress.create({ data: { ...dto, customerId, country: dto.country ?? "IN", isDefault: makeDefault } });
    });
  }

  async updateAddress(customerId: string, id: string, dto: UpdateAddressDto) {
    const res = await this.prisma.customerAddress.updateMany({ where: { id, customerId }, data: dto });
    if (res.count === 0) throw new NotFoundException("Address not found");
    return this.prisma.customerAddress.findUniqueOrThrow({ where: { id } });
  }

  async deleteAddress(customerId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const addr = await tx.customerAddress.findFirst({ where: { id, customerId } });
      if (!addr) throw new NotFoundException("Address not found");
      await tx.customerAddress.delete({ where: { id } });
      if (addr.isDefault) {
        const next = await tx.customerAddress.findFirst({ where: { customerId }, orderBy: { id: "desc" } });
        if (next) await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
      }
    });
    return { id, deleted: true };
  }

  async setDefaultAddress(customerId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.customerAddress.findFirst({ where: { id, customerId }, select: { id: true } }))) throw new NotFoundException("Address not found");
      await tx.customerAddress.updateMany({ where: { customerId, isDefault: true }, data: { isDefault: false } });
      return tx.customerAddress.update({ where: { id }, data: { isDefault: true } });
    });
  }

  // ── wishlist ────────────────────────────────────────────────────────────

  async wishlist(customerId: string) {
    const rows = await this.prisma.wishlistItem.findMany({
      where: { customerId, product: { isActive: true } }, orderBy: { addedAt: "desc" },
      include: { product: { select: { id: true, slug: true, name: true, shortDescription: true, images: { orderBy: { sortOrder: "asc" }, take: 1 }, variants: { where: { isActive: true }, orderBy: { price: "asc" }, take: 1, select: { price: true, comparePrice: true } } } } },
    });
    return rows.map(({ product, ...r }) => ({ ...r, product: { ...product, startingPrice: product.variants[0]?.price ?? null, variants: undefined } }));
  }

  async addToWishlist(customerId: string, productId: string) {
    if (!(await this.prisma.product.findFirst({ where: { id: productId, isActive: true }, select: { id: true } }))) throw new NotFoundException("Product not found");
    return this.prisma.wishlistItem.upsert({ where: { customerId_productId: { customerId, productId } }, create: { customerId, productId }, update: {} });
  }

  async removeFromWishlist(customerId: string, productId: string) {
    await this.prisma.wishlistItem.deleteMany({ where: { customerId, productId } }); // idempotent
    return { productId, removed: true };
  }

  // ── admin ───────────────────────────────────────────────────────────────

  async adminList(q: AdminCustomerQueryDto) {
    const s = q.search?.trim();
    const where: Prisma.CustomerWhereInput = {
      ...(s ? { OR: [{ email: { contains: s, mode: "insensitive" } }, { phone: { contains: s } }, { firstName: { contains: s, mode: "insensitive" } }, { lastName: { contains: s, mode: "insensitive" } }] } : {}),
      ...(q.rfmSegment ? { rfmSegment: q.rfmSegment } : {}),
      ...(q.createdFrom || q.createdTo ? { createdAt: { ...(q.createdFrom ? { gte: q.createdFrom } : {}), ...(q.createdTo ? { lte: q.createdTo } : {}) } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" }, select: { ...CUSTOMER_PUBLIC_SELECT, isActive: true, churnScore: true, predictedLtv: true, rfmSegment: true, _count: { select: { orders: true } } } }),
      this.prisma.customer.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  async adminDetail(id: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      select: { ...CUSTOMER_PUBLIC_SELECT, isActive: true, whatsappConsent: true, addresses: true, churnScore: true, predictedLtv: true, rfmRecency: true, rfmFrequency: true, rfmMonetary: true, rfmSegment: true, predictiveComputedAt: true },
    });
    if (!customer) throw new NotFoundException("Customer not found");
    const paid = [PaymentStatus.PAID, PaymentStatus.PARTIALLY_REFUNDED];
    const [orderCount, lifetime, last, recentOrders, refunded, wishlist] = await Promise.all([
      this.prisma.order.count({ where: { customerId: id } }),
      this.prisma.order.aggregate({ where: { customerId: id, paymentStatus: { in: paid } }, _sum: { totalAmount: true } }),
      this.prisma.order.findFirst({ where: { customerId: id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
      this.prisma.order.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, orderNumber: true, status: true, paymentStatus: true, totalAmount: true, createdAt: true } }),
      this.prisma.refund.aggregate({ where: { order: { customerId: id }, status: "PROCESSED" }, _sum: { amount: true } }),
      this.prisma.wishlistItem.findMany({ where: { customerId: id }, orderBy: { addedAt: "desc" }, take: 50, select: { addedAt: true, product: { select: { id: true, name: true, slug: true, isActive: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } } } } }),
    ]);
    const lifetimeValue = new Prisma.Decimal(lifetime._sum.totalAmount ?? 0).minus(refunded._sum.amount ?? 0);
    // Opt-in is defined by the latest WHATSAPP_MARKETING ConsentRecord, not the denormalised Customer flag.
    const waLatest = await this.prisma.consentRecord.findFirst({ where: { customerId: id, type: "WHATSAPP_MARKETING" }, orderBy: { createdAt: "desc" }, select: { granted: true, createdAt: true, source: true } });
    return { ...customer, whatsappOptIn: { optedIn: waLatest?.granted === true, updatedAt: waLatest?.createdAt ?? null, source: waLatest?.source ?? null }, orderSummary: { orderCount, lifetimeValue: lifetimeValue.toFixed(2), lastOrderAt: last?.createdAt ?? null }, recentOrders, wishlist };
  }
}
