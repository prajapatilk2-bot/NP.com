import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AdminRole, Prisma, PrismaClient, type WalletBucket, type WalletTransactionType } from "@nutropact/database";
import { randomBytes, randomUUID } from "node:crypto";
import { CacheService, customer360Key } from "../../common/cache/cache.service";
import type { AuthUser } from "../../common/types/auth-user";
import { toJson } from "../../common/utils/json.util";
import { PaymentMethodsService } from "../checkout/payment-methods.service";
import { WalletLedgerService } from "./wallet-ledger.service";
import { type WalletConfig, WalletConfigSchema, loadWalletSettings } from "./wallet.config";
import { walletAudience } from "./wallet-audience";
import { WalletNotifier, walletInr } from "./wallet.notifier";

export interface LedgerQuery { type?: WalletTransactionType; bucket?: WalletBucket; direction?: "CREDIT" | "DEBIT"; from?: Date; to?: Date; page?: number; limit?: number; customerId?: string }

const CREDIT_TYPES: WalletTransactionType[] = ["CREDIT_TOPUP", "CREDIT_REFUND", "CREDIT_CASHBACK", "CREDIT_REFERRAL", "CREDIT_BIRTHDAY", "CREDIT_ADMIN"];
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

/** Customer + admin reads, settings, manual adjustments and freeze. All balance changes go through WalletLedgerService. */
@Injectable()
export class WalletService {
  constructor(
    private readonly prisma: PrismaClient, private readonly ledger: WalletLedgerService, private readonly notifier: WalletNotifier,
    private readonly methods: PaymentMethodsService, private readonly cache: CacheService,
  ) {}

  // ── customer ─────────────────────────────────────────────────────────────

  async summary(customerId: string) {
    const s = await loadWalletSettings(this.prisma);
    const allowed = await (await walletAudience(this.prisma, s))(customerId);   // staff-only mode: everyone else sees "off"
    const w = await this.ledger.find(customerId);
    const expiring = w ? await this.prisma.walletTransaction.findMany({
      where: { walletId: w.id, bucket: "PROMO", remainingForExpiryPaise: { gt: 0 }, expiresAt: { not: null } },
      orderBy: { expiresAt: "asc" }, take: 10, select: { id: true, remainingForExpiryPaise: true, expiresAt: true, type: true, note: true },
    }) : [];
    const referral = allowed && s.config.referral.enabled ? await this.referral(customerId, s.config) : null;
    return {
      enabled: allowed, label: s.label,
      cashPaise: w?.cashBalancePaise ?? 0, promoPaise: w?.promoBalancePaise ?? 0, balancePaise: (w?.cashBalancePaise ?? 0) + (w?.promoBalancePaise ?? 0),
      status: w?.status ?? "ACTIVE",
      expiring: expiring.map((l) => ({ id: l.id, paise: l.remainingForExpiryPaise!, expiresAt: l.expiresAt, type: l.type, note: l.note })),
      topup: { enabled: allowed && s.config.topup.enabled, minPaise: s.config.topup.minPaise, maxPaise: s.config.topup.maxPaise, bonusTiers: s.config.topup.bonusTiers },
      usage: { cashMaxPercentBp: s.config.usage.cashMaxPercentBp, promoMaxPercentBp: s.config.usage.promoMaxPercentBp, allowWithCod: s.config.usage.allowWithCod },
      promoExpiryDays: s.config.promo.expiryDays,
      referral,
    };
  }

  /** The customer's referral code (created on first use) and what they earned. */
  private async referral(customerId: string, cfg: WalletConfig) {
    const c = await this.prisma.customer.findUnique({ where: { id: customerId }, select: { referralCode: true } });
    let code = c?.referralCode ?? null;
    for (let i = 0; !code && i < 5; i++) {
      const candidate = Array.from(randomBytes(8), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
      const n = await this.prisma.customer.updateMany({ where: { id: customerId, referralCode: null }, data: { referralCode: candidate } }).catch(() => ({ count: 0 }));
      code = n.count ? candidate : (await this.prisma.customer.findUnique({ where: { id: customerId }, select: { referralCode: true } }))?.referralCode ?? null;
    }
    const [invited, earned] = await Promise.all([
      this.prisma.customer.count({ where: { referredById: customerId } }),
      this.prisma.walletTransaction.aggregate({ where: { wallet: { customerId }, type: "CREDIT_REFERRAL", idempotencyKey: { endsWith: ":referrer" } }, _sum: { amountPaise: true } }),
    ]);
    return { code, referrerRewardPaise: cfg.referral.referrerRewardPaise, refereeRewardPaise: cfg.referral.refereeRewardPaise, minOrderPaise: cfg.referral.minOrderPaise, invited, earnedPaise: earned._sum.amountPaise ?? 0 };
  }

  async transactions(customerId: string, q: LedgerQuery) {
    const w = await this.ledger.find(customerId);
    if (!w) return { data: [], meta: { total: 0, page: 1, limit: q.limit ?? 20, totalPages: 0 } };
    return this.ledgerPage({ ...q, customerId }, false);
  }

  private where(q: LedgerQuery): Prisma.WalletTransactionWhereInput {
    return {
      ...(q.customerId ? { wallet: { customerId: q.customerId } } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.bucket ? { bucket: q.bucket } : {}),
      ...(q.direction === "CREDIT" ? { amountPaise: { gt: 0 } } : q.direction === "DEBIT" ? { amountPaise: { lt: 0 } } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
    };
  }

  async ledgerPage(q: LedgerQuery, admin: boolean) {
    const page = Math.max(1, q.page ?? 1); const limit = Math.min(100, Math.max(1, q.limit ?? 20));
    const where = this.where(q);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.walletTransaction.findMany({
        where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit,
        select: {
          id: true, type: true, bucket: true, amountPaise: true, balanceAfterPaise: true, referenceType: true, referenceId: true, expiresAt: true, remainingForExpiryPaise: true, note: true, createdAt: true,
          ...(admin ? { idempotencyKey: true, createdBy: true, metadata: true, wallet: { select: { customerId: true, customer: { select: { email: true, firstName: true, lastName: true } } } } } : {}),
        },
      }),
      this.prisma.walletTransaction.count({ where }),
    ]);
    return { data: rows, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  // ── admin: settings ──────────────────────────────────────────────────────

  async getSettings() {
    const s = await loadWalletSettings(this.prisma);
    return { ...s, config: s.config };
  }

  async updateSettings(dto: { enabled?: boolean; label?: string; description?: string | null; config?: unknown }, admin: AuthUser) {
    const before = await loadWalletSettings(this.prisma);
    let config: WalletConfig | undefined;
    if (dto.config !== undefined) {
      const r = WalletConfigSchema.safeParse(dto.config);
      if (!r.success) throw new BadRequestException(`Invalid wallet settings: ${r.error.issues.map((i) => `${i.path.join(".") || "config"}: ${i.message}`).join("; ")}`);
      config = r.data;
      if (config.topup.minPaise > config.topup.maxPaise) throw new BadRequestException("Minimum top-up can't be above the maximum");
      // Switching cashback / referrals ON starts the clock now (history never pays out); keep the start date while it stays on.
      const now = new Date().toISOString();
      // Widening the audience (staff test → everyone) restarts the clock too, so test-period orders don't pay out retroactively.
      const sameAudience = before.config.access.audience === config.access.audience;
      config.cashback.startsAt = config.cashback.enabled ? (sameAudience && before.config.cashback.enabled && before.config.cashback.startsAt ? before.config.cashback.startsAt : now) : null;
      config.referral.startsAt = config.referral.enabled ? (sameAudience && before.config.referral.enabled && before.config.referral.startsAt ? before.config.referral.startsAt : now) : null;
    }
    await this.methods.update("WALLET", {
      ...(dto.enabled !== undefined ? { isEnabled: dto.enabled } : {}), ...(dto.label !== undefined ? { label: dto.label } : {}), ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(config ? { config: config as unknown as Record<string, unknown> } : {}),
    }, admin.id);
    await this.prisma.auditLog.create({ data: { adminUserId: admin.id, action: "WALLET_SETTINGS", entity: "PaymentMethodConfig", entityId: "WALLET", before: toJson({ enabled: before.enabled, config: before.config }), after: toJson({ enabled: dto.enabled ?? before.enabled, config: config ?? before.config }) } });
    return this.getSettings();
  }

  // ── admin: customer wallet ───────────────────────────────────────────────

  async adminCustomerWallet(customerId: string) {
    const customer = await this.prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, email: true, firstName: true, lastName: true, referralCode: true, referredById: true } });
    if (!customer) throw new NotFoundException("Customer not found");
    const w = await this.ledger.find(customerId);
    const [topups, audit, reconcile, settings] = await Promise.all([
      w ? this.prisma.walletTopup.findMany({ where: { walletId: w.id }, orderBy: { createdAt: "desc" }, take: 20 }) : Promise.resolve([]),
      this.prisma.auditLog.findMany({ where: { entity: "Wallet", entityId: customerId }, orderBy: { createdAt: "desc" }, take: 50, include: { adminUser: { select: { email: true, firstName: true, lastName: true } } } }),
      this.ledger.reconcile(customerId),
      loadWalletSettings(this.prisma),
    ]);
    return {
      customer, enabled: settings.enabled,
      wallet: w ? { id: w.id, cashPaise: w.cashBalancePaise, promoPaise: w.promoBalancePaise, balancePaise: w.cashBalancePaise + w.promoBalancePaise, status: w.status, frozenReason: w.frozenReason, updatedAt: w.updatedAt } : null,
      topups, audit, reconciled: reconcile.ok, adminMaxPaise: settings.config.adminLimits.adminMaxPaise,
    };
  }

  /** Manual credit/debit: mandatory reason, ADMIN up to the configured limit, SUPER_ADMIN unlimited, everyone else refused. */
  async adjust(customerId: string, dto: { direction: "CREDIT" | "DEBIT"; bucket: WalletBucket; amountPaise: number; reason: string; requestId?: string; expiresAt?: Date }, admin: AuthUser) {
    const reason = dto.reason?.trim();
    if (!reason || reason.length < 3) throw new BadRequestException("A reason is required for manual wallet changes");
    if (admin.role !== AdminRole.SUPER_ADMIN) {
      if (admin.role !== AdminRole.ADMIN) throw new ForbiddenException("Only admins can change wallet balances");
      const limit = (await loadWalletSettings(this.prisma)).config.adminLimits.adminMaxPaise;
      if (dto.amountPaise > limit) throw new ForbiddenException(`Your role can adjust at most ${walletInr(limit)} at a time; ask a super admin`);
    }
    if (!(await this.prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } }))) throw new NotFoundException("Customer not found");
    const key = `admin:${dto.requestId ?? randomUUID()}`;
    const result = await this.prisma.$transaction(async (tx) => {
      const base = { customerId, bucket: dto.bucket, amountPaise: dto.amountPaise, key, referenceType: "ADMIN", referenceId: admin.id, note: reason, createdBy: admin.id, metadata: { adminEmail: admin.email } };
      const r = dto.direction === "CREDIT"
        ? await this.ledger.credit(tx, { ...base, type: "CREDIT_ADMIN", ...(dto.bucket === "PROMO" && dto.expiresAt ? { expiresAt: dto.expiresAt } : {}) })
        : await this.ledger.debit(tx, { ...base, type: "DEBIT_ADMIN", allowFrozen: true });
      if (r.created) await tx.auditLog.create({ data: { adminUserId: admin.id, action: dto.direction === "CREDIT" ? "WALLET_CREDIT" : "WALLET_DEBIT", entity: "Wallet", entityId: customerId, after: toJson({ bucket: dto.bucket, amountPaise: dto.amountPaise, reason, transactionId: r.transaction.id }) } });
      return r;
    });
    void this.cache.del(customer360Key(customerId));
    if (result.created && dto.direction === "CREDIT") this.notifier.notify(customerId, "NutroPact Cash added", `${walletInr(dto.amountPaise)} was added to your NutroPact Cash.`);
    return { transaction: result.transaction, duplicate: !result.created, wallet: (await this.adminCustomerWallet(customerId)).wallet };
  }

  async setFrozen(customerId: string, frozen: boolean, reason: string | undefined, admin: AuthUser) {
    if (frozen && !reason?.trim()) throw new BadRequestException("A reason is required to freeze a wallet");
    if (!(await this.prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } }))) throw new NotFoundException("Customer not found");
    const w = await this.ledger.setStatus(customerId, frozen, reason?.trim() ?? null);
    await this.prisma.auditLog.create({ data: { adminUserId: admin.id, action: frozen ? "WALLET_FREEZE" : "WALLET_UNFREEZE", entity: "Wallet", entityId: customerId, after: toJson({ reason: reason ?? null }) } });
    return { status: w.status, frozenReason: w.frozenReason };
  }

  // ── admin: dashboard + export ────────────────────────────────────────────

  async dashboard(from?: Date, to?: Date) {
    const range = from || to ? Prisma.sql`AND t."createdAt" >= ${from ?? new Date(0)} AND t."createdAt" <= ${to ?? new Date()}` : Prisma.empty;
    const [liability] = await this.prisma.$queryRaw<Array<{ cash: bigint | null; promo: bigint | null; wallets: bigint; funded: bigint; frozen: bigint }>>`
      SELECT SUM("cashBalancePaise") AS cash, SUM("promoBalancePaise") AS promo, COUNT(*) AS wallets,
             COUNT(*) FILTER (WHERE "cashBalancePaise" + "promoBalancePaise" > 0) AS funded, COUNT(*) FILTER (WHERE "status" = 'FROZEN') AS frozen FROM "Wallet"`;
    const byType = await this.prisma.$queryRaw<Array<{ type: string; bucket: string; paise: bigint; count: bigint }>>`
      SELECT t."type"::text AS type, t."bucket"::text AS bucket, SUM(t."amountPaise") AS paise, COUNT(*) AS count FROM "WalletTransaction" t WHERE true ${range} GROUP BY 1, 2`;
    const sum = (types: string[], bucket?: string) => byType.filter((r) => types.includes(r.type) && (!bucket || r.bucket === bucket)).reduce((n, r) => n + Number(r.paise), 0);
    const top = await this.prisma.wallet.findMany({ orderBy: [{ cashBalancePaise: "desc" }], take: 10, where: { OR: [{ cashBalancePaise: { gt: 0 } }, { promoBalancePaise: { gt: 0 } }] }, include: { customer: { select: { email: true, firstName: true, lastName: true } } } });
    return {
      liability: { cashPaise: Number(liability?.cash ?? 0), promoPaise: Number(liability?.promo ?? 0), totalPaise: Number(liability?.cash ?? 0) + Number(liability?.promo ?? 0), wallets: Number(liability?.wallets ?? 0), funded: Number(liability?.funded ?? 0), frozen: Number(liability?.frozen ?? 0) },
      period: {
        topupsPaise: sum(["CREDIT_TOPUP"], "CASH"), topupBonusPaise: sum(["CREDIT_TOPUP"], "PROMO"), cashbackPaise: sum(["CREDIT_CASHBACK"]), referralPaise: sum(["CREDIT_REFERRAL"]),
        birthdayPaise: sum(["CREDIT_BIRTHDAY"]), refundsPaise: sum(["CREDIT_REFUND"]), adminCreditsPaise: sum(["CREDIT_ADMIN"]),
        spentOnOrdersPaise: -sum(["DEBIT_ORDER"]), expiredPaise: -sum(["DEBIT_EXPIRY"]), adminDebitsPaise: -sum(["DEBIT_ADMIN", "DEBIT_REVERSAL"]),
      },
      byType: byType.map((r) => ({ type: r.type, bucket: r.bucket, paise: Number(r.paise), count: Number(r.count) })),
      topBalances: top.map((w) => ({ customerId: w.customerId, email: w.customer.email, name: `${w.customer.firstName} ${w.customer.lastName}`.trim(), cashPaise: w.cashBalancePaise, promoPaise: w.promoBalancePaise, status: w.status })),
      reconcile: await this.ledger.reconcile(),
    };
  }

  /** Ledger as CSV (max 50k rows), rupees with 2 decimals; cells that could be read as formulas are quoted with a leading '. */
  async exportCsv(q: LedgerQuery): Promise<string> {
    const rows = await this.prisma.walletTransaction.findMany({ where: this.where(q), orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 50_000, include: { wallet: { select: { customerId: true, customer: { select: { email: true } } } } } });
    const cell = (v: unknown) => {
      let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
      if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ["createdAt", "customerId", "email", "type", "bucket", "direction", "amount", "balanceAfter", "referenceType", "referenceId", "idempotencyKey", "expiresAt", "note", "createdBy"];
    const lines = rows.map((r) => [r.createdAt, r.wallet.customerId, r.wallet.customer.email, r.type, r.bucket, CREDIT_TYPES.includes(r.type) ? "CREDIT" : "DEBIT", (r.amountPaise / 100).toFixed(2), (r.balanceAfterPaise / 100).toFixed(2), r.referenceType, r.referenceId, r.idempotencyKey, r.expiresAt, r.note, r.createdBy].map(cell).join(","));
    return [head.join(","), ...lines].join("\n") + "\n";
  }
}
