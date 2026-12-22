import { BadRequestException, Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { OrderStatus, Prisma, PrismaClient } from "@nutropact/database";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { ProviderSettingsService } from "../../common/providers/provider-settings.service";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import type { AuthUser } from "../../common/types/auth-user";
import { PaymentGatewayRegistry } from "../payments/gateways/gateway.registry";
import { PaymentsService } from "../payments/payments.service";
import { DeliveryConfigDto, GatewayParamDto, GatewaySelectionDto, MethodCodeParamDto, PaymentReportQueryDto, PincodeParamDto, PincodeQueryDto, ReorderPaymentMethodsDto, UpdatePaymentMethodDto } from "./dto/checkout.dto";
import { DeliveryConfigSchema } from "./method-config";
import { PaymentMethodsService } from "./payment-methods.service";
import { DELIVERY_CONFIG_KEY, PricingService } from "./pricing.service";

/** Public: what the product page needs to answer "can you deliver to my pincode, when, with COD, for how much?". */
@ApiTags("Checkout")
@Public()
@Controller("checkout")
export class CheckoutController {
  constructor(private readonly pricing: PricingService) {}

  @Get("pincode/:pincode")
  @ApiDoc("Delivery ETA, charges and COD availability for a pincode (uses the same rules as checkout)", { errors: [400] })
  async pincode(@Param() { pincode }: PincodeParamDto, @Query() q: PincodeQueryDto) {
    const amount = q.amountPaise ?? 0;
    const lines = q.productId ? (await this.pricing.productLine(q.productId)) : [];
    const r = await this.pricing.calculate({ merch: { subtotal: amount / 100, discount: 0, freeShipping: false, lines }, address: { pincode } });
    const cod = r.methods.find((m) => m.code === "COD");
    const partial = r.methods.find((m) => m.code === "PARTIAL_COD");
    return {
      pincode, serviceable: true, zone: r.delivery.zoneId ? { id: r.delivery.zoneId } : null,
      etaText: r.delivery.etaText,
      standard: { chargePaise: r.delivery.standardChargePaise, freeAbovePaise: r.delivery.freeAbovePaise, amountToFreePaise: r.delivery.amountToFreePaise },
      express: r.delivery.expressAvailable ? { chargePaise: r.delivery.expressChargePaise } : null,
      cod: { available: !!cod?.eligible || !!partial?.eligible, feePaise: cod?.eligible ? cod.feePaise : 0, reason: cod?.eligible || partial?.eligible ? null : (cod?.reason ?? partial?.reason ?? "Cash on delivery is not available") },
    };
  }
}

@ApiTags("Admin / Payments & Delivery")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/payments-delivery")
export class AdminPaymentsDeliveryController {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly methods: PaymentMethodsService,
    private readonly pricing: PricingService,
    private readonly gateways: PaymentGatewayRegistry,
    private readonly payments: PaymentsService,
    private readonly providerSettings: ProviderSettingsService,
    private readonly audit: SecurityAuditService,
  ) {}

  @Get()
  @ApiDoc("Payment methods, delivery rule and gateway status for the admin screen", { errors: [401, 403] })
  async overview() {
    const [methods, delivery, activeId, fallbackId, zones] = await Promise.all([
      this.methods.list(), this.pricing.deliveryConfig(), this.gateways.activeId(), this.gateways.fallbackId(),
      this.prisma.shippingZone.count({ where: { isActive: true } }),
    ]);
    const gateways = await Promise.all(this.gateways.list().map(async (g) => ({ id: g.id, configured: await g.isConfigured(), active: g.id === activeId, fallback: g.id === fallbackId })));
    return { methods, delivery, gateways, activeZones: zones };
  }

  @Roles(...ADMIN_WRITE) @Patch("methods/:code")
  @ApiDoc("Update a payment method (label, icon, enabled, primary, eligibility, settings)", { errors: [400, 401, 403, 404] })
  updateMethod(@Param() { code }: MethodCodeParamDto, @Body() dto: UpdatePaymentMethodDto, @CurrentUser() admin: AuthUser) {
    return this.methods.update(code, dto, admin.id);
  }

  @Roles(...ADMIN_WRITE) @Post("methods/:code/primary") @HttpCode(200)
  @ApiDoc("Make this the primary (preselected, shown first) method", { errors: [400, 401, 403, 404] })
  setPrimary(@Param() { code }: MethodCodeParamDto, @CurrentUser() admin: AuthUser) { return this.methods.setPrimary(code, admin.id); }

  @Roles(...ADMIN_WRITE) @Post("methods/reorder") @HttpCode(200)
  @ApiDoc("Set the checkout order of payment methods", { errors: [400, 401, 403] })
  reorder(@Body() dto: ReorderPaymentMethodsDto, @CurrentUser() admin: AuthUser) { return this.methods.reorder(dto.codes, admin.id); }

  @Roles(...ADMIN_WRITE) @Put("delivery")
  @ApiDoc("Save the delivery charge rule", { errors: [400, 401, 403] })
  async saveDelivery(@Body() dto: DeliveryConfigDto, @CurrentUser() admin: AuthUser) {
    const r = DeliveryConfigSchema.safeParse(dto.config);
    if (!r.success) throw new BadRequestException(`Invalid delivery settings: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    if (r.data.mode === "FREE_ABOVE" && r.data.freeAbovePaise === null) throw new BadRequestException("Set the free-delivery threshold for 'free above' mode");
    if (r.data.mode === "WEIGHT_SLABS" && !r.data.weightSlabs.length) throw new BadRequestException("Add at least one weight slab");
    const value = JSON.stringify(r.data);
    await this.prisma.settings.upsert({ where: { key: DELIVERY_CONFIG_KEY }, update: { value }, create: { key: DELIVERY_CONFIG_KEY, value } });
    this.audit.log("DELIVERY_CONFIG_UPDATE", { actor: admin.id, actorType: "admin", metadata: { mode: r.data.mode } });
    return r.data;
  }

  @Roles(...ADMIN_WRITE) @Put("gateways")
  @ApiDoc("Choose the active payment gateway and an optional fallback (keys stay in Integrations)", { errors: [400, 401, 403] })
  async saveGateways(@Body() dto: GatewaySelectionDto, @CurrentUser() admin: AuthUser) {
    if (dto.fallback === dto.active) throw new BadRequestException("The fallback must be a different gateway (or none)");
    for (const [key, value] of [["payment.active_gateway", dto.active], ["payment.fallback_gateway", dto.fallback]] as const) {
      await this.prisma.settings.upsert({ where: { key }, update: { value }, create: { key, value } });
    }
    this.providerSettings.invalidate();
    this.audit.log("PAYMENT_GATEWAY_SELECT", { actor: admin.id, actorType: "admin", metadata: { ...dto } });
    return this.overview();
  }

  @Roles(...ADMIN_WRITE) @Post("gateways/:id/test") @HttpCode(200)
  @ApiDoc("Test connection: a ₹1 order against the gateway (nothing is stored)", { errors: [401, 403] })
  testGateway(@Param() { id }: GatewayParamDto) { return this.payments.testGateway(id); }

  @Get("reports")
  @ApiDoc("COD vs prepaid, COD fee collected, advances (non-cancelled orders in range; default last 30 days)", { errors: [401, 403] })
  async reports(@Query() q: PaymentReportQueryDto) {
    const to = q.to ? new Date(q.to) : new Date();
    const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * 86_400_000);
    const where: Prisma.OrderWhereInput = { createdAt: { gte: from, lte: to }, status: { not: OrderStatus.CANCELLED } };
    const groups = await this.prisma.order.groupBy({
      by: ["paymentMethod"], where, _count: { _all: true },
      _sum: { totalAmount: true, codFeePaise: true, prepaidDiscountPaise: true, advanceAmountPaise: true, codAmountPaise: true },
    });
    const delivered = await this.prisma.order.aggregate({ where: { ...where, status: OrderStatus.DELIVERED, paymentMethod: { in: ["COD", "PARTIAL_COD"] } }, _sum: { codFeePaise: true, codAmountPaise: true }, _count: { _all: true } });
    const rows = groups.map((g) => ({
      method: g.paymentMethod, orders: g._count._all, revenuePaise: Math.round(Number(g._sum.totalAmount ?? 0) * 100),
      codFeePaise: g._sum.codFeePaise ?? 0, prepaidDiscountPaise: g._sum.prepaidDiscountPaise ?? 0,
      advancePaise: g._sum.advanceAmountPaise ?? 0, dueOnDeliveryPaise: g._sum.codAmountPaise ?? 0,
    }));
    const total = rows.reduce((s, r) => s + r.orders, 0);
    return {
      from: from.toISOString(), to: to.toISOString(), rows,
      shareOfOrders: Object.fromEntries(rows.map((r) => [r.method, total ? Math.round((r.orders / total) * 1000) / 10 : 0])),
      codFeeCollectedPaise: delivered._sum.codFeePaise ?? 0, codCollectedOnDeliveryPaise: delivered._sum.codAmountPaise ?? 0, deliveredCodOrders: delivered._count._all,
    };
  }
}
