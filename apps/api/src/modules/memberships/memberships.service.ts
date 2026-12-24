import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { toJson } from "../../common/utils/json.util";
import {
  CreateMembershipPlanDto,
  CreateSubscriptionDto,
  CancelSubscriptionDto,
  MembershipPlanDto,
  MembershipSubscriptionDto,
  MembershipStatsDto,
  MemberProductPriceDto,
  MemberProductPriceResponseDto,
  MemberProductPriceQueryDto,
  PlanQueryDto,
  SubscriptionQueryDto,
  UpdateMembershipPlanDto,
} from "./dto/membership.dto";

/** Membership system: plans, subscriptions and member product pricing. */
@Injectable()
export class MembershipsService {
  constructor(private readonly prisma: PrismaClient) {}

  // ── Plans ─────────────────────────────────────────────────────────────────

  async listPlans(q: PlanQueryDto) {
    const where: Prisma.MembershipPlanWhereInput = {};
    if (q.search) {
      where.OR = [
        { name: { contains: q.search, mode: "insensitive" } },
        { slug: { contains: q.search, mode: "insensitive" } },
      ];
    }
    if (q.isActive !== undefined) where.isActive = q.isActive;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.membershipPlan.findMany({
        where,
        ...skipTake(q),
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { subscriptions: { where: { isActive: true } } } } },
      }),
      this.prisma.membershipPlan.count({ where }),
    ]);
    return paginated(
      rows.map((r) => this.planDto(r, r._count.subscriptions)),
      total,
      q,
    );
  }

  async getPlan(id: string) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException("Membership plan not found");
    return this.planDto(plan);
  }

  async getPlanBySlug(slug: string) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { slug } });
    if (!plan) throw new NotFoundException("Membership plan not found");
    return plan;
  }

  async createPlan(dto: CreateMembershipPlanDto, actorId?: string) {
    // Slug uniqueness is enforced by DB; check reserved slugs first
    if (RESERVED_PLAN_SLUGS.includes(dto.slug)) {
      throw new BadRequestException(`Slug "${dto.slug}" is reserved`);
    }
    const plan = await this.prisma.membershipPlan.create({
      data: {
        slug: dto.slug,
        name: dto.name,
        price: dto.price,
        durationMonths: dto.durationMonths ?? 1,
        isActive: dto.isActive ?? true,
        brandingColor: dto.brandingColor ?? null,
        welcomeMessage: dto.welcomeMessage ?? null,
        benefits: toJson(dto.benefits ?? []),
        customBenefitDescriptions: toJson(dto.customBenefitDescriptions ?? {}),
      },
    });
    return this.planDto(plan);
  }

  async updatePlan(id: string, dto: UpdateMembershipPlanDto, actorId?: string) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException("Membership plan not found");
    const updated = await this.prisma.membershipPlan.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.price !== undefined ? { price: dto.price } : {}),
        ...(dto.durationMonths !== undefined ? { durationMonths: dto.durationMonths } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.brandingColor !== undefined ? { brandingColor: dto.brandingColor ?? null } : {}),
        ...(dto.welcomeMessage !== undefined ? { welcomeMessage: dto.welcomeMessage ?? null } : {}),
        ...(dto.benefits !== undefined ? { benefits: toJson(dto.benefits) } : {}),
        ...(dto.customBenefitDescriptions !== undefined ? { customBenefitDescriptions: toJson(dto.customBenefitDescriptions) } : {}),
      },
    });
    return this.planDto(updated);
  }

  async deletePlan(id: string) {
    const plan = await this.prisma.membershipPlan.findUnique({
      where: { id },
      include: { subscriptions: { where: { isActive: true }, take: 1 } },
    });
    if (!plan) throw new NotFoundException("Membership plan not found");
    if (plan.subscriptions.length > 0) {
      throw new BadRequestException("Cannot delete a plan that has active subscribers");
    }
    await this.prisma.membershipPlan.delete({ where: { id } });
    return { id, deleted: true };
  }

  // ── Subscriptions ─────────────────────────────────────────────────────────

  async listSubscriptions(q: SubscriptionQueryDto) {
    const where: Prisma.MembershipSubscriptionWhereInput = {};
    if (q.customerId) where.customerId = q.customerId;
    if (q.planId) where.planId = q.planId;
    if (q.isActive !== undefined) where.isActive = q.isActive;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.membershipSubscription.findMany({
        where,
        ...skipTake(q),
        orderBy: { createdAt: "desc" },
        include: { customer: { select: { id: true, firstName: true, lastName: true, email: true } }, plan: { select: { id: true, name: true } } },
      }),
      this.prisma.membershipSubscription.count({ where }),
    ]);
    return paginated(
      rows.map((r) => this.subscriptionDto(r)),
      total,
      q,
    );
  }

  async createSubscription(customerId: string, dto: CreateSubscriptionDto) {
    const plan = await this.prisma.membershipPlan.findUnique({ where: { id: dto.planId } });
    if (!plan || !plan.isActive) throw new NotFoundException("Membership plan not found or inactive");
    // Check for existing active subscription
    const existing = await this.prisma.membershipSubscription.findFirst({
      where: { customerId, isActive: true },
    });
    if (existing) {
      throw new BadRequestException("Customer already has an active membership subscription");
    }
    const startDate = new Date();
    let endDate: Date | null = null;
    if (plan.durationMonths && plan.durationMonths > 0) {
      endDate = new Date(startDate);
      endDate.setMonth(endDate.getMonth() + plan.durationMonths);
    }
    const subscription = await this.prisma.membershipSubscription.create({
      data: {
        customerId,
        planId: plan.id,
        startDate,
        endDate,
        isActive: true,
        autoRenew: dto.autoRenew ?? false,
      },
      include: { customer: { select: { id: true, firstName: true, lastName: true, email: true } }, plan: { select: { id: true, name: true } } },
    });
    return this.subscriptionDto(subscription);
  }

  async cancelSubscription(id: string, dto: CancelSubscriptionDto) {
    const sub = await this.prisma.membershipSubscription.findUnique({ where: { id } });
    if (!sub) throw new NotFoundException("Subscription not found");
    if (!sub.isActive) throw new BadRequestException("Subscription is already inactive");
    return this.prisma.membershipSubscription.update({
      where: { id },
      data: { isActive: false, autoRenew: false },
    });
  }

  async renewSubscription(id: string) {
    const sub = await this.prisma.membershipSubscription.findUnique({ where: { id }, include: { plan: true } });
    if (!sub) throw new NotFoundException("Subscription not found");
    if (!sub.plan.isActive) throw new BadRequestException("Plan is no longer active");
    const startDate = new Date();
    let endDate: Date | null = null;
    if (sub.plan.durationMonths && sub.plan.durationMonths > 0) {
      endDate = new Date(startDate);
      endDate.setMonth(endDate.getMonth() + sub.plan.durationMonths);
    }
    return this.prisma.membershipSubscription.update({
      where: { id },
      data: { isActive: true, startDate, endDate, autoRenew: sub.autoRenew },
    });
  }

  // ── Member Product Pricing ────────────────────────────────────────────────

  async listMemberProductPrices(q: MemberProductPriceQueryDto) {
    const where: Prisma.MemberProductPriceWhereInput = {};
    if (q.isFreeForMembers !== undefined) where.isFreeForMembers = q.isFreeForMembers;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.memberProductPrice.findMany({
        where,
        ...skipTake(q),
        orderBy: { createdAt: "desc" },
        include: { product: { select: { id: true, name: true, slug: true } } },
      }),
      this.prisma.memberProductPrice.count({ where }),
    ]);
    return paginated(
      rows.map((r) => this.memberProductPriceDto(r)),
      total,
      q,
    );
  }

  async setMemberProductPrice(dto: MemberProductPriceDto) {
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product) throw new NotFoundException("Product not found");
    const price = await this.prisma.memberProductPrice.upsert({
      where: { productId: dto.productId },
      create: {
        productId: dto.productId,
        memberPrice: dto.memberPrice ?? null,
        isFreeForMembers: dto.isFreeForMembers ?? false,
        freeForMembersStartDate: dto.freeForMembersStartDate ?? null,
        freeForMembersEndDate: dto.freeForMembersEndDate ?? null,
      },
      update: {
        ...(dto.memberPrice !== undefined ? { memberPrice: dto.memberPrice ?? null } : {}),
        ...(dto.isFreeForMembers !== undefined ? { isFreeForMembers: dto.isFreeForMembers } : {}),
        ...(dto.freeForMembersStartDate !== undefined ? { freeForMembersStartDate: dto.freeForMembersStartDate ?? null } : {}),
        ...(dto.freeForMembersEndDate !== undefined ? { freeForMembersEndDate: dto.freeForMembersEndDate ?? null } : {}),
      },
      include: { product: { select: { id: true, name: true, slug: true } } },
    });
    return this.memberProductPriceDto(price);
  }

  async removeMemberProductPrice(productId: string) {
    const price = await this.prisma.memberProductPrice.findUnique({ where: { productId } });
    if (!price) throw new NotFoundException("Member product price not found");
    await this.prisma.memberProductPrice.delete({ where: { productId } });
    return { productId, deleted: true };
  }

  // ── Stats ─────────────────────────────────────────────────────────────────

  async stats(): Promise<MembershipStatsDto> {
    const now = new Date();
    const thirtyDaysFromNow = new Date(now);
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);
    const [
      totalPlans,
      activePlans,
      totalSubscribers,
      activeSubscribers,
      expiringSoon,
    ] = await Promise.all([
      this.prisma.membershipPlan.count(),
      this.prisma.membershipPlan.count({ where: { isActive: true } }),
      this.prisma.membershipSubscription.count(),
      this.prisma.membershipSubscription.count({ where: { isActive: true } }),
      this.prisma.membershipSubscription.count({
        where: { isActive: true, endDate: { lte: thirtyDaysFromNow, gt: now } },
      }),
    ]);
    return {
      totalPlans,
      activePlans,
      totalSubscribers,
      activeSubscribers,
      monthlyRevenue: 0,
      expiringSoon,
    };
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private planDto(plan: any, subscriberCount?: number): MembershipPlanDto {
    return {
      id: plan.id,
      name: plan.name,
      slug: plan.slug,
      price: String(plan.price),
      durationMonths: plan.durationMonths,
      isActive: plan.isActive,
      brandingColor: plan.brandingColor ?? null,
      welcomeMessage: plan.welcomeMessage ?? null,
      benefits: plan.benefits ?? [],
      customBenefitDescriptions: plan.customBenefitDescriptions ?? {},
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
      ...(subscriberCount !== undefined ? { subscriberCount } : {}),
    };
  }

  private subscriptionDto(sub: any): MembershipSubscriptionDto {
    return {
      id: sub.id,
      customerId: sub.customerId,
      planId: sub.planId,
      startDate: sub.startDate,
      endDate: sub.endDate ?? null,
      isActive: sub.isActive,
      autoRenew: sub.autoRenew,
      createdAt: sub.createdAt,
      customerName: sub.customer ? `${sub.customer.firstName} ${sub.customer.lastName}`.trim() : null,
      customerEmail: sub.customer?.email ?? null,
      planName: sub.plan?.name ?? null,
    };
  }

  private memberProductPriceDto(price: any): MemberProductPriceResponseDto {
    return {
      id: price.id,
      productId: price.productId,
      memberPrice: price.memberPrice ? String(price.memberPrice) : null,
      isFreeForMembers: price.isFreeForMembers,
      freeForMembersStartDate: price.freeForMembersStartDate ?? null,
      freeForMembersEndDate: price.freeForMembersEndDate ?? null,
      createdAt: price.createdAt,
      updatedAt: price.updatedAt,
      productName: price.product?.name ?? null,
      productSlug: price.product?.slug ?? null,
    };
  }
}

// Reserved slugs shared with DTO validation
const RESERVED_PLAN_SLUGS = [
  "admin", "api", "shop", "cart", "checkout", "account", "memberships", "login",
  "register", "forgot-password", "reset-password", "verify-email", "verify-phone", "track-order",
  "search", "products", "categories", "blog", "sitemap", "robots", "security-policy",
];
