import { Injectable, Logger } from "@nestjs/common";
import { PrismaClient, type WalletTopup } from "@nutropact/database";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { WalletLedgerService } from "./wallet-ledger.service";
import { WalletNotifier, walletInr } from "./wallet.notifier";

export type SettleOutcome = "CREDITED" | "ALREADY_CREDITED" | "AMOUNT_MISMATCH";

/**
 * Credits a gateway-verified top-up exactly once, whichever arrives first or twice: the browser verify call, the signed
 * webhook or the redirect return. Guards: PENDING → PAID flip (only one caller wins) and the ledger key topup:<id>.
 */
@Injectable()
export class WalletTopupSettlementService {
  private readonly logger = new Logger(WalletTopupSettlementService.name);
  constructor(private readonly prisma: PrismaClient, private readonly ledger: WalletLedgerService, private readonly notifier: WalletNotifier, private readonly audit: SecurityAuditService) {}

  /** Our top-up for this gateway order id, or null (then it is an order payment or a partial-COD token). */
  find(gatewayOrderId: string | undefined | null): Promise<WalletTopup | null> {
    return gatewayOrderId ? this.prisma.walletTopup.findUnique({ where: { providerOrderId: gatewayOrderId } }) : Promise.resolve(null);
  }

  async settle(topup: WalletTopup, paid: { gatewayPaymentId: string; amountPaise?: number }): Promise<SettleOutcome> {
    if (paid.amountPaise !== undefined && Math.abs(paid.amountPaise - topup.amountPaise) > 1) {
      this.audit.log("PAYMENT_AMOUNT_MISMATCH", { severity: "WARN", metadata: { kind: "wallet_topup", topupId: topup.id, expectedPaise: topup.amountPaise, gotPaise: paid.amountPaise } });
      return "AMOUNT_MISMATCH";
    }
    const credited = await this.prisma.$transaction(async (tx) => {
      const flipped = await tx.walletTopup.updateMany({ where: { id: topup.id, status: { not: "PAID" } }, data: { status: "PAID", providerPaymentId: paid.gatewayPaymentId, paidAt: new Date(), failureReason: null } });
      if (!flipped.count) return false;
      const base = { customerId: topup.customerId, referenceType: "TOPUP", referenceId: topup.id, createdBy: "payment" };
      await this.ledger.credit(tx, { ...base, bucket: "CASH", type: "CREDIT_TOPUP", amountPaise: topup.amountPaise, key: `topup:${topup.id}`, note: "Money added" });
      if (topup.bonusPaise > 0) await this.ledger.credit(tx, { ...base, bucket: "PROMO", type: "CREDIT_TOPUP", amountPaise: topup.bonusPaise, key: `topup:${topup.id}:bonus`, note: "Top-up bonus" });
      return true;
    });
    if (!credited) return "ALREADY_CREDITED";
    this.notifier.notify(topup.customerId, "Money added to NutroPact Cash", `${walletInr(topup.amountPaise)} was added to your NutroPact Cash${topup.bonusPaise ? ` (plus a ${walletInr(topup.bonusPaise)} bonus)` : ""}.`);
    return "CREDITED";
  }

  /** Never downgrades a paid top-up. */
  async fail(gatewayOrderId: string, reason: string) {
    await this.prisma.walletTopup.updateMany({ where: { providerOrderId: gatewayOrderId, status: "PENDING" }, data: { status: "FAILED", failureReason: reason.slice(0, 500) } });
  }
}
