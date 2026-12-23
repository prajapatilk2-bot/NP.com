import { InjectQueue, Process, Processor } from "@nestjs/bull";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import type { Job, Queue } from "bull";
import { cashbackFor, toPaise } from "../checkout/pricing.engine";
import { OrdersService } from "../orders/orders.service";
import { WalletLedgerService } from "./wallet-ledger.service";
import { walletAudience } from "./wallet-audience";
import { loadWalletSettings } from "./wallet.config";
import { WalletNotifier, walletInr } from "./wallet.notifier";

export const WALLET_QUEUE = "wallet-jobs";
export const WALLET_JOBS = ["cashback", "referral", "expiry", "expiry-reminders", "release-unpaid"] as const;
export type WalletJob = (typeof WALLET_JOBS)[number];
const DAY = 86_400_000;
const BATCH = 500;
/** "Your promo balance expires soon" goes out this many days ahead. */
export const EXPIRY_NOTICE_DAYS = 7;
const date = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * Scheduled wallet work. Every job is safe to re-run at any time: each credit/debit has a unique ledger key
 * (cashback:<orderId>, referral:<refereeId>:referrer|referee, expiry:<creditId>), so a retry or an overlap never pays twice.
 */
@Injectable()
export class WalletRewardsService implements OnModuleInit {
  private readonly logger = new Logger(WalletRewardsService.name);
  constructor(private readonly prisma: PrismaClient, private readonly ledger: WalletLedgerService, private readonly notifier: WalletNotifier, private readonly orders: OrdersService, @InjectQueue(WALLET_QUEUE) private readonly queue: Queue) {}

  onModuleInit() {
    const add = (name: WalletJob, cron: string) => this.queue.add(name, {}, { repeat: { cron, tz: "UTC" }, jobId: `wallet-${name}`, removeOnComplete: true, removeOnFail: 20 })
      .catch((e: Error) => this.logger.warn(`could not schedule ${name}: ${e.message}`));
    void add("cashback", "15 * * * *");          // hourly
    void add("referral", "20 * * * *");          // hourly
    void add("expiry", "30 20 * * *");           // 02:00 IST
    void add("expiry-reminders", "30 4 * * *");  // 10:00 IST
    void add("release-unpaid", "*/10 * * * *");  // every 10 minutes
  }

  run(job: WalletJob) {
    switch (job) {
      case "cashback": return this.runCashback();
      case "referral": return this.runReferral();
      case "expiry": return this.runExpiry();
      case "expiry-reminders": return this.runExpiryReminders();
      case "release-unpaid": return this.runReleaseUnpaid();
    }
  }

  /** Cashback (promo) on orders delivered more than the return window ago, placed after cashback was switched on. */
  async runCashback() {
    const s = await loadWalletSettings(this.prisma);
    const c = s.config.cashback;
    if (!s.enabled || !c.enabled || c.percentBp <= 0 || !c.startsAt) return { skipped: true, credited: 0 };
    const cutoff = new Date(Date.now() - c.returnWindowDays * DAY);
    const orders = await this.prisma.$queryRaw<Array<{ id: string; orderNumber: string; customerId: string; totalAmount: string; walletPromoPaise: number }>>`
      SELECT o."id", o."orderNumber", o."customerId", o."totalAmount"::text AS "totalAmount", o."walletPromoPaise" FROM "Order" o
       WHERE o."status" = 'DELIVERED' AND o."customerId" IS NOT NULL AND o."createdAt" >= ${new Date(c.startsAt)}
         AND EXISTS (SELECT 1 FROM "OrderStatusHistory" h WHERE h."orderId" = o."id" AND h."toStatus" = 'DELIVERED' AND h."createdAt" <= ${cutoff})
         AND NOT EXISTS (SELECT 1 FROM "WalletTransaction" t WHERE t."idempotencyKey" = 'cashback:' || o."id")
       ORDER BY o."createdAt" LIMIT ${BATCH}`;
    const audience = await walletAudience(this.prisma, s);
    let credited = 0; let paise = 0;
    for (const o of orders) {
      if (!(await audience(o.customerId))) continue;
      // Earned on what the customer actually paid: the total minus promo wallet money (cash wallet money counts as paid).
      const amount = cashbackFor({ paidPaise: toPaise(o.totalAmount) - o.walletPromoPaise, percentBp: c.percentBp, capPaise: c.capPaise, minOrderPaise: c.minOrderPaise });
      if (amount <= 0) continue;
      const r = await this.prisma.$transaction((tx) => this.ledger.credit(tx, { customerId: o.customerId, bucket: "PROMO", type: "CREDIT_CASHBACK", amountPaise: amount, key: `cashback:${o.id}`, referenceType: "CASHBACK", referenceId: o.id, note: `Cashback on order #${o.orderNumber}` }));
      if (r.created) { credited++; paise += amount; this.notifier.notify(o.customerId, "You earned NutroPact Cash", `${walletInr(amount)} cashback for order #${o.orderNumber} is now in your NutroPact Cash.`); }
    }
    return { skipped: false, credited, paise };
  }

  /** Referral rewards once the new customer's first delivered order clears the return window (both sides, promo). */
  async runReferral() {
    const s = await loadWalletSettings(this.prisma);
    const r = s.config.referral;
    if (!s.enabled || !r.enabled || !r.startsAt || (r.referrerRewardPaise <= 0 && r.refereeRewardPaise <= 0)) return { skipped: true, rewarded: 0 };
    const cutoff = new Date(Date.now() - s.config.cashback.returnWindowDays * DAY);
    const rows = await this.prisma.$queryRaw<Array<{ refereeId: string; referrerId: string; orderNumber: string }>>`
      SELECT DISTINCT ON (c."id") c."id" AS "refereeId", c."referredById" AS "referrerId", o."orderNumber" FROM "Customer" c
        JOIN "Order" o ON o."customerId" = c."id" AND o."status" = 'DELIVERED' AND o."totalAmount" * 100 >= ${r.minOrderPaise}
       WHERE c."referredById" IS NOT NULL AND c."referredById" <> c."id" AND c."createdAt" >= ${new Date(r.startsAt)}
         AND EXISTS (SELECT 1 FROM "OrderStatusHistory" h WHERE h."orderId" = o."id" AND h."toStatus" = 'DELIVERED' AND h."createdAt" <= ${cutoff})
         AND NOT EXISTS (SELECT 1 FROM "WalletTransaction" t WHERE t."idempotencyKey" = 'referral:' || c."id" || ':referee')
       ORDER BY c."id", o."createdAt" LIMIT ${BATCH}`;
    const audience = await walletAudience(this.prisma, s);
    let rewarded = 0;
    for (const x of rows) {
      if (!(await audience(x.refereeId)) || !(await audience(x.referrerId))) continue;
      await this.prisma.$transaction(async (tx) => {
        const base = { bucket: "PROMO" as const, type: "CREDIT_REFERRAL" as const, referenceType: "REFERRAL", referenceId: x.refereeId };
        // The referee's key is always written (even for a ₹0 reward) so the pair is settled exactly once.
        if (r.refereeRewardPaise > 0) await this.ledger.credit(tx, { ...base, customerId: x.refereeId, amountPaise: r.refereeRewardPaise, key: `referral:${x.refereeId}:referee`, note: "Welcome reward for joining with a referral" });
        if (r.referrerRewardPaise > 0) await this.ledger.credit(tx, { ...base, customerId: x.referrerId, amountPaise: r.referrerRewardPaise, key: `referral:${x.refereeId}:referrer`, note: "Referral reward" });
      });
      rewarded++;
      if (r.referrerRewardPaise > 0) this.notifier.notify(x.referrerId, "Referral reward", `${walletInr(r.referrerRewardPaise)} NutroPact Cash: someone you referred just completed their first order.`);
      if (r.refereeRewardPaise > 0) this.notifier.notify(x.refereeId, "Welcome reward", `${walletInr(r.refereeRewardPaise)} NutroPact Cash was added for joining with a referral.`);
    }
    return { skipped: false, rewarded };
  }

  /** Expires the unspent part of every promo credit past its date. */
  async runExpiry() {
    const lots = await this.prisma.walletTransaction.findMany({ where: { bucket: "PROMO", remainingForExpiryPaise: { gt: 0 }, expiresAt: { lte: new Date() } }, select: { id: true }, take: BATCH * 4 });
    const perCustomer = new Map<string, number>();
    for (const l of lots) {
      try {
        const r = await this.ledger.expireLot(l.id);
        if (r) perCustomer.set(r.customerId, (perCustomer.get(r.customerId) ?? 0) + r.paise);
      } catch (e) { this.logger.warn(`expiry of ${l.id} failed: ${(e as Error).message}`); }
    }
    for (const [customerId, paise] of perCustomer) this.notifier.notify(customerId, "Promo balance expired", `${walletInr(paise)} of promotional NutroPact Cash expired today.`);
    return { expiredLots: lots.length, customers: perCustomer.size, paise: [...perCustomer.values()].reduce((a, b) => a + b, 0) };
  }

  /**
   * Online orders that took wallet money but were never paid: after `unpaidRelease.afterMinutes` they are cancelled (stock released,
   * coupon freed) and the wallet money goes back through the normal refund path (cash → cash, promo → promo, key refund:<order>:<n>).
   * Orders with any captured payment are left alone, and the cancel itself refuses a paid order, so a payment racing the job wins.
   */
  async runReleaseUnpaid() {
    const s = await loadWalletSettings(this.prisma);
    const u = s.config.unpaidRelease;
    if (!u.enabled) return { skipped: true, released: 0 };
    const cutoff = new Date(Date.now() - u.afterMinutes * 60_000);
    const stale = await this.prisma.order.findMany({
      where: {
        status: "PENDING", paymentStatus: "PENDING", paymentMethod: "PREPAID", walletPaise: { gt: 0 }, createdAt: { lt: cutoff },
        payments: { none: { status: "CAPTURED" } },
      },
      select: { id: true, orderNumber: true, customerId: true, walletPaise: true }, orderBy: { createdAt: "asc" }, take: BATCH,
    });
    let released = 0; let paise = 0;
    for (const o of stale) {
      try {
        await this.orders.cancel(o.id, { type: "system" }, `Not paid within ${u.afterMinutes} minutes — NutroPact Cash returned`, { onlyUnpaid: true });
        released++; paise += o.walletPaise;
        if (o.customerId) this.notifier.notify(o.customerId, "Order cancelled", `Order #${o.orderNumber} wasn't paid in time, so it was cancelled and ${walletInr(o.walletPaise)} was returned to your NutroPact Cash.`);
      } catch (e) { this.logger.debug(`release of ${o.orderNumber} skipped: ${(e as Error).message}`); }   // paid / cancelled meanwhile
    }
    return { skipped: false, released, paise };
  }

  /** One reminder per promo credit, EXPIRY_NOTICE_DAYS before it expires. */
  async runExpiryReminders() {
    const now = Date.now();
    const lots = await this.prisma.walletTransaction.findMany({
      where: { bucket: "PROMO", remainingForExpiryPaise: { gt: 0 }, expiryNotifiedAt: null, expiresAt: { gt: new Date(now), lte: new Date(now + EXPIRY_NOTICE_DAYS * DAY) } },
      select: { id: true, remainingForExpiryPaise: true, expiresAt: true, wallet: { select: { customerId: true } } }, take: BATCH * 4,
    });
    const perCustomer = new Map<string, { paise: number; first: Date }>();
    for (const l of lots) {
      const claimed = await this.prisma.walletTransaction.updateMany({ where: { id: l.id, expiryNotifiedAt: null }, data: { expiryNotifiedAt: new Date() } });
      if (!claimed.count) continue;
      const cur = perCustomer.get(l.wallet.customerId) ?? { paise: 0, first: l.expiresAt! };
      perCustomer.set(l.wallet.customerId, { paise: cur.paise + l.remainingForExpiryPaise!, first: l.expiresAt! < cur.first ? l.expiresAt! : cur.first });
    }
    for (const [customerId, v] of perCustomer) this.notifier.notify(customerId, "Use your NutroPact Cash soon", `${walletInr(v.paise)} of promotional NutroPact Cash expires on ${date(v.first)}. Use it on your next order!`);
    return { reminded: perCustomer.size, lots: lots.length };
  }
}

@Processor(WALLET_QUEUE)
export class WalletQueueProcessor {
  private readonly logger = new Logger(WalletQueueProcessor.name);
  constructor(private readonly rewards: WalletRewardsService) {}

  private async go(name: WalletJob) {
    const r = await this.rewards.run(name);
    this.logger.log(`wallet ${name}: ${JSON.stringify(r)}`);
    return r;
  }
  @Process("cashback") cashback(_j: Job) { return this.go("cashback"); }
  @Process("referral") referral(_j: Job) { return this.go("referral"); }
  @Process("expiry") expiry(_j: Job) { return this.go("expiry"); }
  @Process("expiry-reminders") reminders(_j: Job) { return this.go("expiry-reminders"); }
  @Process("release-unpaid") releaseUnpaid(_j: Job) { return this.go("release-unpaid"); }
}
