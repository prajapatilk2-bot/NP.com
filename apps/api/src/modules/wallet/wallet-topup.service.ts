import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { topupBonus } from "../checkout/pricing.engine";
import { PaymentGatewayRegistry } from "../payments/gateways/gateway.registry";
import { RazorpayService } from "../payments/razorpay.service";
import { WalletLedgerService } from "./wallet-ledger.service";
import { WalletTopupSettlementService } from "./wallet-topup-settlement.service";
import { walletAudience } from "./wallet-audience";
import { loadWalletSettings } from "./wallet.config";
import { walletInr } from "./wallet.notifier";

/** Gateway order ids for top-ups start with this (and are ≤ 25 chars for PayU / CCAvenue). */
export const TOPUP_PREFIX = "WT";

/**
 * Add money to NutroPact Cash through the ACTIVE payment gateway (then the fallback), exactly like an order payment. The amount and
 * bonus are fixed server-side when the top-up is created; the credit happens only after the gateway proves payment
 * (signature / server check / signed webhook / signed return), once.
 */
@Injectable()
export class WalletTopupService {
  private readonly logger = new Logger(WalletTopupService.name);
  constructor(
    private readonly prisma: PrismaClient, private readonly gateways: PaymentGatewayRegistry, private readonly razorpay: RazorpayService,
    private readonly ledger: WalletLedgerService, private readonly settlement: WalletTopupSettlementService,
  ) {}

  async create(customerId: string, amountPaise: number, origin?: string) {
    const s = await loadWalletSettings(this.prisma);
    if (!s.config.topup.enabled || !(await (await walletAudience(this.prisma, s))(customerId))) throw new ConflictException({ message: "Adding money is not available right now", code: "TOPUP_DISABLED" });
    if (!Number.isInteger(amountPaise) || amountPaise < s.config.topup.minPaise || amountPaise > s.config.topup.maxPaise) {
      throw new BadRequestException(`Add between ${walletInr(s.config.topup.minPaise)} and ${walletInr(s.config.topup.maxPaise)}`);
    }
    const wallet = await this.ledger.getOrCreate(customerId);
    if (wallet.status === "FROZEN") throw new ConflictException({ message: "Your NutroPact Cash is on hold. Please contact support.", code: "WALLET_FROZEN" });
    const candidates = await this.gateways.candidates();
    await candidates[0]!.assertConfigured(); // 503 "Payment not configured — contact support"
    const customer = await this.prisma.customer.findUniqueOrThrow({ where: { id: customerId }, select: { firstName: true, lastName: true, email: true, phone: true } });
    const bonusPaise = topupBonus(s.config.topup.bonusTiers, amountPaise);
    const topup = await this.prisma.walletTopup.create({ data: { walletId: wallet.id, customerId, amountPaise, bonusPaise } });
    const base = (process.env.API_PUBLIC_URL || origin || "").replace(/\/+$/, "");
    const ref = `${TOPUP_PREFIX}${topup.id.slice(-12)}${Date.now().toString(36).slice(-6)}`.slice(0, 25);

    let created: Awaited<ReturnType<(typeof candidates)[number]["createOrder"]>> | undefined;
    let gateway = candidates[0]!;
    for (const [i, g] of candidates.entries()) {
      gateway = g;
      try {
        created = await g.createOrder({
          amount: amountPaise, currency: "INR", orderId: ref,
          customerName: `${customer.firstName} ${customer.lastName}`.trim() || "Customer", customerEmail: customer.email, customerPhone: (customer.phone ?? "").replace(/\D/g, "").slice(-10) || "9999999999",
          notes: { type: "wallet_topup", topupId: topup.id }, returnUrl: base ? `${base}/api/v1/payments/return?gateway=${g.id}` : undefined,
        });
        break;
      } catch (e) {
        if (i === candidates.length - 1) { await this.prisma.walletTopup.update({ where: { id: topup.id }, data: { status: "FAILED", failureReason: (e as Error).message.slice(0, 500) } }); throw e; }
        this.logger.warn(`Gateway ${g.id} could not create the top-up (${(e as Error).message}); trying the fallback gateway`);
      }
    }
    await this.prisma.walletTopup.update({ where: { id: topup.id }, data: { provider: this.gateways.providerOf(gateway.id), providerOrderId: created!.gatewayOrderId } });
    const publicKey = await gateway.publicKey();
    const out = { topupId: topup.id, amountPaise, bonusPaise, gateway: gateway.id, mode: gateway.getCheckoutMode(), gatewayOrderId: created!.gatewayOrderId, paymentUrl: created!.paymentUrl, checkoutData: created!.checkoutData, publicKey, amount: amountPaise, currency: "INR" };
    return gateway.id === "razorpay" ? { ...out, razorpayOrderId: created!.gatewayOrderId, keyId: publicKey } : out;
  }

  /** Browser callback for SDK gateways. Redirect gateways (PayU, CCAvenue) are settled by their signed return / webhook. */
  async verify(customerId: string, dto: { topupId: string; gatewayOrderId: string; gatewayPaymentId?: string; signature?: string }) {
    const topup = await this.prisma.walletTopup.findUnique({ where: { id: dto.topupId } });
    if (!topup || topup.customerId !== customerId || topup.providerOrderId !== dto.gatewayOrderId || !topup.provider) throw new NotFoundException("Top-up not found");
    if (topup.status !== "PAID") {
      const gateway = this.gateways.forProvider(topup.provider);
      if (!gateway) throw new NotFoundException("Top-up not found");
      await gateway.assertConfigured();
      if (gateway.id === "razorpay") {
        if (!dto.gatewayPaymentId || !dto.signature || !(await this.razorpay.verifyCheckoutSignature(dto.gatewayOrderId, dto.gatewayPaymentId, dto.signature))) {
          throw new BadRequestException({ message: "Payment signature verification failed", code: "INVALID_SIGNATURE" });
        }
        await this.settlement.settle(topup, { gatewayPaymentId: dto.gatewayPaymentId });
      } else {
        const r = await gateway.verifyPayment({ gatewayOrderId: dto.gatewayOrderId, gatewayPaymentId: dto.gatewayPaymentId ?? "", signature: dto.signature ?? "" });
        if (!r.verified) throw new BadRequestException({ message: "Payment could not be verified yet. If money was deducted it will be added automatically.", code: "TOPUP_NOT_VERIFIED" });
        const outcome = await this.settlement.settle(topup, { gatewayPaymentId: r.gatewayPaymentId || `${gateway.id}_${dto.gatewayOrderId}`, amountPaise: r.amount });
        if (outcome === "AMOUNT_MISMATCH") throw new BadRequestException({ message: "Paid amount does not match the top-up", code: "AMOUNT_MISMATCH" });
      }
    }
    const fresh = await this.prisma.walletTopup.findUniqueOrThrow({ where: { id: topup.id } });
    const w = await this.ledger.find(customerId);
    return { topupId: fresh.id, status: fresh.status, amountPaise: fresh.amountPaise, bonusPaise: fresh.bonusPaise, balancePaise: (w?.cashBalancePaise ?? 0) + (w?.promoBalancePaise ?? 0) };
  }

  async status(customerId: string, topupId: string) {
    const t = await this.prisma.walletTopup.findUnique({ where: { id: topupId } });
    if (!t || t.customerId !== customerId) throw new NotFoundException("Top-up not found");
    return { topupId: t.id, status: t.status, amountPaise: t.amountPaise, bonusPaise: t.bonusPaise, failureReason: t.failureReason };
  }
}
