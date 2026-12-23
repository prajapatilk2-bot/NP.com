import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, PrismaClient, type Wallet, type WalletBucket, type WalletTransaction, type WalletTransactionType } from "@nutropact/database";
import { toJson } from "../../common/utils/json.util";
import { loadWalletSettings } from "./wallet.config";

type Tx = Prisma.TransactionClient;
const DAY = 86_400_000;
/** Promo money that comes back on a refund keeps its old expiry, but never less than this many days from the refund. */
export const PROMO_REFUND_MIN_DAYS = 7;

export interface CreditInput {
  customerId: string;
  bucket: WalletBucket;
  type: WalletTransactionType;
  amountPaise: number;
  key: string;
  referenceType?: string;
  referenceId?: string;
  note?: string;
  createdBy?: string;
  metadata?: Record<string, unknown>;
  /** PROMO only. Omitted = now + Admin → Wallet → promo expiry days. */
  expiresAt?: Date | null;
}
export type DebitInput = Omit<CreditInput, "expiresAt"> & { /** Customer spending is refused on a frozen wallet; admin debits pass this. */ allowFrozen?: boolean };
export interface LedgerResult { transaction: WalletTransaction; created: boolean }

/** 409 the checkout understands: the balance moved between the quote and the order. */
export const balanceChanged = (message = "Your NutroPact Cash balance changed — please review checkout") => new ConflictException({ message, code: "WALLET_BALANCE_CHANGED" });

/**
 * The only code that changes wallet balances. Every change: lock the wallet row (FOR UPDATE) → idempotency check on the business
 * key → balance update + exactly one ledger row, inside the caller's transaction. The CHECK constraints are the last line of defence.
 */
@Injectable()
export class WalletLedgerService {
  constructor(private readonly prisma: PrismaClient) {}

  /** Read-only: the wallet or null (never creates). */
  find(customerId: string) {
    return this.prisma.wallet.findUnique({ where: { customerId } });
  }

  async getOrCreate(customerId: string, tx: Tx | PrismaClient = this.prisma): Promise<Wallet> {
    return tx.wallet.upsert({ where: { customerId }, create: { customerId }, update: {} });
  }

  /** Creates the wallet if needed, then locks its row until the transaction ends. */
  private async lock(tx: Tx, customerId: string): Promise<Wallet> {
    await tx.$executeRaw`INSERT INTO "Wallet" ("id", "customerId", "updatedAt") VALUES (${`wal_${customerId}`}, ${customerId}, NOW()) ON CONFLICT ("customerId") DO NOTHING`;
    const rows = await tx.$queryRaw<Wallet[]>`SELECT * FROM "Wallet" WHERE "customerId" = ${customerId} FOR UPDATE`;
    if (!rows[0]) throw new NotFoundException("Wallet not found");
    return rows[0];
  }

  private async existing(tx: Tx, key: string) {
    return tx.walletTransaction.findUnique({ where: { idempotencyKey: key } });
  }

  private assertAmount(n: number) {
    if (!Number.isInteger(n) || n <= 0) throw new BadRequestException("Wallet amounts must be a positive whole number of paise");
  }

  async credit(tx: Tx, p: CreditInput): Promise<LedgerResult> {
    this.assertAmount(p.amountPaise);
    const w = await this.lock(tx, p.customerId);
    const done = await this.existing(tx, p.key);
    if (done) return { transaction: done, created: false };
    let expiresAt: Date | null = null;
    if (p.bucket === "PROMO") {
      expiresAt = p.expiresAt === undefined ? new Date(Date.now() + (await loadWalletSettings(tx)).config.promo.expiryDays * DAY) : p.expiresAt;
    }
    const field = p.bucket === "CASH" ? "cashBalancePaise" : "promoBalancePaise";
    const after = w[field] + p.amountPaise;
    await tx.wallet.update({ where: { id: w.id }, data: { [field]: after, version: { increment: 1 } } });
    const transaction = await tx.walletTransaction.create({
      data: {
        walletId: w.id, type: p.type, bucket: p.bucket, amountPaise: p.amountPaise, balanceAfterPaise: after,
        referenceType: p.referenceType ?? null, referenceId: p.referenceId ?? null, idempotencyKey: p.key,
        expiresAt, remainingForExpiryPaise: p.bucket === "PROMO" ? p.amountPaise : null,
        note: p.note ?? null, createdBy: p.createdBy ?? "system", metadata: toJson(p.metadata ?? {}),
      },
    });
    return { transaction, created: true };
  }

  async debit(tx: Tx, p: DebitInput): Promise<LedgerResult> {
    this.assertAmount(p.amountPaise);
    const w = await this.lock(tx, p.customerId);
    const done = await this.existing(tx, p.key);
    if (done) return { transaction: done, created: false };
    if (w.status === "FROZEN" && !p.allowFrozen) throw new ConflictException({ message: "Your NutroPact Cash is on hold. Please contact support.", code: "WALLET_FROZEN" });
    const field = p.bucket === "CASH" ? "cashBalancePaise" : "promoBalancePaise";
    if (w[field] < p.amountPaise) throw balanceChanged();
    const lots = p.bucket === "PROMO" ? await this.consumeLots(tx, w.id, p.amountPaise, p.type === "DEBIT_EXPIRY" ? p.referenceId : undefined) : [];
    const after = w[field] - p.amountPaise;
    await tx.wallet.update({ where: { id: w.id }, data: { [field]: after, version: { increment: 1 } } });
    const transaction = await tx.walletTransaction.create({
      data: {
        walletId: w.id, type: p.type, bucket: p.bucket, amountPaise: -p.amountPaise, balanceAfterPaise: after,
        referenceType: p.referenceType ?? null, referenceId: p.referenceId ?? null, idempotencyKey: p.key,
        note: p.note ?? null, createdBy: p.createdBy ?? "system", metadata: toJson({ ...(p.metadata ?? {}), ...(lots.length ? { lots } : {}) }),
      },
    });
    return { transaction, created: true };
  }

  /**
   * Spends promo credits earliest expiry first (an expiry debit spends exactly its own credit). Returns what it took from each,
   * so a refund can give promo money back with the expiry it had.
   */
  private async consumeLots(tx: Tx, walletId: string, amount: number, onlyLotId?: string) {
    const lots = await tx.$queryRaw<Array<{ id: string; remaining: number; expiresAt: Date | null }>>`
      SELECT "id", "remainingForExpiryPaise" AS remaining, "expiresAt" FROM "WalletTransaction"
       WHERE "walletId" = ${walletId} AND "bucket" = 'PROMO' AND "remainingForExpiryPaise" > 0 ${onlyLotId ? Prisma.sql`AND "id" = ${onlyLotId}` : Prisma.empty}
       ORDER BY "expiresAt" ASC NULLS LAST, "createdAt" ASC FOR UPDATE`;
    const used: Array<{ id: string; paise: number; expiresAt: string | null }> = [];
    let left = amount;
    for (const l of lots) {
      if (left <= 0) break;
      const take = Math.min(l.remaining, left);
      await tx.walletTransaction.update({ where: { id: l.id }, data: { remainingForExpiryPaise: l.remaining - take } });
      used.push({ id: l.id, paise: take, expiresAt: l.expiresAt ? new Date(l.expiresAt).toISOString() : null });
      left -= take;
    }
    // Promo balance and unspent credits always agree (reconcile() checks it); a gap here means the ledger is inconsistent.
    if (left > 0) throw new ConflictException({ message: "Promo balance does not match its credits — run Admin → Wallet → Reconcile", code: "WALLET_LOTS_MISMATCH" });
    return used;
  }

  // ── orders ───────────────────────────────────────────────────────────────

  /** Spends wallet money on a new order, in the order's transaction (a failure rolls the order back). */
  async debitForOrder(tx: Tx, o: { customerId: string; orderId: string; orderNumber: string; cashPaise: number; promoPaise: number }) {
    const base = { customerId: o.customerId, type: "DEBIT_ORDER" as const, referenceType: "ORDER", referenceId: o.orderId, createdBy: o.customerId, note: `Order #${o.orderNumber}` };
    if (o.promoPaise > 0) await this.debit(tx, { ...base, bucket: "PROMO", amountPaise: o.promoPaise, key: `order:${o.orderId}:promo` });
    if (o.cashPaise > 0) await this.debit(tx, { ...base, bucket: "CASH", amountPaise: o.cashPaise, key: `order:${o.orderId}:cash` });
  }

  /** The n of the next refund event on an order (refund:<orderId>:<n>). Callers hold the Order row lock. */
  async nextRefundEvent(tx: Tx, orderId: string): Promise<number> {
    const r = await tx.$queryRaw<Array<{ n: number | null }>>`
      SELECT MAX(("metadata"->>'refundEvent')::int) AS n FROM "WalletTransaction" WHERE "referenceId" = ${orderId} AND "type" = 'CREDIT_REFUND'`;
    return Number(r[0]?.n ?? 0) + 1;
  }

  /** Wallet-paid money already given back for an order, per bucket. */
  async returnedForOrder(tx: Tx | PrismaClient, orderId: string) {
    const rows = await tx.walletTransaction.groupBy({ by: ["bucket"], where: { referenceType: "ORDER", referenceId: orderId, type: "CREDIT_REFUND" }, _sum: { amountPaise: true } });
    const of = (b: WalletBucket) => rows.find((r) => r.bucket === b)?._sum.amountPaise ?? 0;
    return { cashPaise: of("CASH"), promoPaise: of("PROMO") };
  }

  /**
   * Gives back wallet-paid money for an order (cash first, then promo; all that is left when `amountPaise` is omitted). Promo comes
   * back with the expiry it had, at least PROMO_REFUND_MIN_DAYS out. Keys: refund:<orderId>:<n> and refund:<orderId>:<n>:promo.
   */
  async returnOrderWallet(tx: Tx, o: { id: string; orderNumber: string; customerId: string | null; walletCashPaise: number; walletPromoPaise: number }, n: number, opts: { amountPaise?: number; reason: string; actor: string }) {
    if (!o.customerId || o.walletCashPaise + o.walletPromoPaise <= 0) return { cashPaise: 0, promoPaise: 0 };
    const back = await this.returnedForOrder(tx, o.id);
    let left = opts.amountPaise ?? Infinity;
    const cash = Math.max(0, Math.min(o.walletCashPaise - back.cashPaise, left)); left -= cash;
    const promo = Math.max(0, Math.min(o.walletPromoPaise - back.promoPaise, left));
    if (opts.amountPaise !== undefined && cash + promo < opts.amountPaise) {
      throw new BadRequestException(`Only ₹${((o.walletCashPaise + o.walletPromoPaise - back.cashPaise - back.promoPaise) / 100).toFixed(2)} of wallet-paid money is left to return`);
    }
    const base = { customerId: o.customerId, type: "CREDIT_REFUND" as const, referenceType: "ORDER", referenceId: o.id, createdBy: opts.actor, note: `${opts.reason} — order #${o.orderNumber}`, metadata: { refundEvent: n, source: "WALLET_PAID" } };
    if (cash > 0) await this.credit(tx, { ...base, bucket: "CASH", amountPaise: cash, key: `refund:${o.id}:${n}` });
    if (promo > 0) {
      const debit = await tx.walletTransaction.findUnique({ where: { idempotencyKey: `order:${o.id}:promo` }, select: { metadata: true } });
      const lots = ((debit?.metadata as { lots?: Array<{ expiresAt: string | null }> } | null)?.lots ?? []).map((l) => (l.expiresAt ? Date.parse(l.expiresAt) : Infinity));
      const latest = lots.length ? Math.max(...lots) : Date.now();
      const expiresAt = latest === Infinity ? null : new Date(Math.max(latest, Date.now() + PROMO_REFUND_MIN_DAYS * DAY));
      await this.credit(tx, { ...base, bucket: "PROMO", amountPaise: promo, key: `refund:${o.id}:${n}:promo`, expiresAt });
    }
    return { cashPaise: cash, promoPaise: promo };
  }

  /** Online-paid money refunded into the wallet as cash (instead of the gateway). Key: refund:<orderId>:<n>:payment[:<paymentId>]. */
  async refundPaymentToWallet(tx: Tx, p: { orderId: string; orderNumber: string; customerId: string; amountPaise: number; n: number; paymentId: string; reason: string; actor: string }) {
    return this.credit(tx, {
      customerId: p.customerId, bucket: "CASH", type: "CREDIT_REFUND", amountPaise: p.amountPaise, key: `refund:${p.orderId}:${p.n}:payment:${p.paymentId}`,
      referenceType: "ORDER_PAYMENT", referenceId: p.orderId, createdBy: p.actor, note: `${p.reason} — order #${p.orderNumber} (paid online, refunded to NutroPact Cash)`,
      metadata: { refundEvent: p.n, source: "PAYMENT", paymentId: p.paymentId },
    });
  }

  // ── admin ────────────────────────────────────────────────────────────────

  async setStatus(customerId: string, frozen: boolean, reason: string | null) {
    return this.prisma.$transaction(async (tx) => {
      const w = await this.lock(tx, customerId);
      return tx.wallet.update({ where: { id: w.id }, data: { status: frozen ? "FROZEN" : "ACTIVE", frozenReason: frozen ? reason : null, version: { increment: 1 } } });
    });
  }

  // ── expiry ───────────────────────────────────────────────────────────────

  /** Expires one promo credit's unspent part (key expiry:<creditId>, so a re-run never expires twice). */
  async expireLot(lotId: string) {
    return this.prisma.$transaction(async (tx) => {
      const lot = await tx.walletTransaction.findUnique({ where: { id: lotId }, include: { wallet: { select: { customerId: true } } } });
      if (!lot || !lot.remainingForExpiryPaise || !lot.expiresAt || lot.expiresAt > new Date()) return null;
      const r = await this.debit(tx, {
        customerId: lot.wallet.customerId, bucket: "PROMO", type: "DEBIT_EXPIRY", amountPaise: lot.remainingForExpiryPaise, key: `expiry:${lot.id}`,
        referenceType: "EXPIRY", referenceId: lot.id, allowFrozen: true, note: "Promo balance expired",
      });
      return r.created ? { customerId: lot.wallet.customerId, paise: lot.remainingForExpiryPaise } : null;
    });
  }

  // ── reconciliation ───────────────────────────────────────────────────────

  /**
   * For every wallet (or one): balance = sum of its ledger per bucket, the last ledger row's balanceAfter = balance,
   * promo balance = unspent promo credits, and nothing negative. Returns only the wallets that DON'T reconcile.
   */
  async reconcile(customerId?: string) {
    const where = customerId ? Prisma.sql`WHERE w."customerId" = ${customerId}` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<Array<{ walletId: string; customerId: string; cash: number; promo: number; ledgerCash: bigint | null; ledgerPromo: bigint | null; lotsRemaining: bigint | null; lastCash: number | null; lastPromo: number | null }>>`
      SELECT w."id" AS "walletId", w."customerId", w."cashBalancePaise" AS cash, w."promoBalancePaise" AS promo,
        (SELECT SUM("amountPaise") FROM "WalletTransaction" t WHERE t."walletId" = w."id" AND t."bucket" = 'CASH') AS "ledgerCash",
        (SELECT SUM("amountPaise") FROM "WalletTransaction" t WHERE t."walletId" = w."id" AND t."bucket" = 'PROMO') AS "ledgerPromo",
        (SELECT SUM("remainingForExpiryPaise") FROM "WalletTransaction" t WHERE t."walletId" = w."id" AND t."bucket" = 'PROMO') AS "lotsRemaining",
        (SELECT "balanceAfterPaise" FROM "WalletTransaction" t WHERE t."walletId" = w."id" AND t."bucket" = 'CASH' ORDER BY "createdAt" DESC, "id" DESC LIMIT 1) AS "lastCash",
        (SELECT "balanceAfterPaise" FROM "WalletTransaction" t WHERE t."walletId" = w."id" AND t."bucket" = 'PROMO' ORDER BY "createdAt" DESC, "id" DESC LIMIT 1) AS "lastPromo"
      FROM "Wallet" w ${where}`;
    const problems = rows.flatMap((r) => {
      const lc = Number(r.ledgerCash ?? 0); const lp = Number(r.ledgerPromo ?? 0); const lots = Number(r.lotsRemaining ?? 0);
      const issues: string[] = [];
      if (lc !== r.cash) issues.push(`cash balance ${r.cash} ≠ ledger ${lc}`);
      if (lp !== r.promo) issues.push(`promo balance ${r.promo} ≠ ledger ${lp}`);
      if (lots !== r.promo) issues.push(`promo balance ${r.promo} ≠ unspent promo credits ${lots}`);
      if (r.lastCash !== null && r.lastCash !== r.cash) issues.push(`last cash entry says ${r.lastCash}`);
      if (r.lastPromo !== null && r.lastPromo !== r.promo) issues.push(`last promo entry says ${r.lastPromo}`);
      return issues.length ? [{ walletId: r.walletId, customerId: r.customerId, issues }] : [];
    });
    return { wallets: rows.length, ok: problems.length === 0, problems };
  }
}
