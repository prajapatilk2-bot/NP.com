import type { PrismaClient } from "@nutropact/database";
import { z } from "zod";
import { lenient } from "../checkout/lenient";

const paise = z.number().int().min(0).max(100_000_000);
const bp = z.number().int().min(0).max(10_000);

/**
 * Admin → Wallet settings. Stored in the WALLET PaymentMethodConfig row's `config` (its isEnabled is the master switch), so
 * Payments & Delivery and the Wallet screen edit the same thing. Money in paise, percentages in basis points.
 */
export const WalletConfigSchema = z.object({
  topup: z.object({
    enabled: z.boolean().default(false),
    minPaise: paise.default(10_000),
    maxPaise: paise.default(1_000_000),
    /** Bonus credited as PROMO balance; the best matching tier wins. */
    bonusTiers: z.array(z.object({
      minPaise: paise, type: z.enum(["FLAT", "PERCENT"]).default("FLAT"), flatPaise: paise.default(0), percentBp: bp.default(0), maxPaise: paise.nullable().default(null),
    })).max(10).default([]),
  }).prefault({}),
  usage: z.object({
    /** Max share of an order total payable from cash balance. */
    cashMaxPercentBp: bp.default(10_000),
    /** Max share of an order total payable from promo balance. */
    promoMaxPercentBp: bp.default(2_000),
    /** Can wallet money be combined with cash on delivery / partial COD? */
    allowWithCod: z.boolean().default(true),
  }).prefault({}),
  promo: z.object({ expiryDays: z.number().int().min(1).max(3650).default(90) }).prefault({}),
  cashback: z.object({
    enabled: z.boolean().default(false),
    percentBp: bp.default(0),
    capPaise: paise.nullable().default(null),
    minOrderPaise: paise.nullable().default(null),
    /** Credited this many days after delivery (the return window). */
    returnWindowDays: z.number().int().min(0).max(90).default(7),
    /** Set when cashback is switched on: only orders placed from then on earn it (never years of history at once). */
    startsAt: z.string().datetime().nullable().default(null),
  }).prefault({}),
  refunds: z.object({
    /** Where refunds of online-paid money go on cancel / RTO. Wallet-paid money always goes back to the wallet. */
    defaultDestination: z.enum(["ORIGINAL", "WALLET"]).default("ORIGINAL"),
  }).prefault({}),
  referral: z.object({
    enabled: z.boolean().default(false),
    referrerRewardPaise: paise.default(0),
    refereeRewardPaise: paise.default(0),
    /** The new customer's first delivered order must be at least this (after the return window). */
    minOrderPaise: paise.default(0),
    /** Set when referrals are switched on: only customers who sign up from then on earn rewards. */
    startsAt: z.string().datetime().nullable().default(null),
  }).prefault({}),
  birthday: z.object({
    /** Credit promo balance on the customer's birthday instead of the gift-bundle message (Birthday automation). */
    enabled: z.boolean().default(false),
    amountPaise: paise.default(0),
    expiryDays: z.number().int().min(1).max(365).default(30),
  }).prefault({}),
  /** Who sees NutroPact Cash while it is on. STAFF = only customer accounts whose email belongs to an active admin/team member (live testing). */
  access: z.object({ audience: z.enum(["EVERYONE", "STAFF"]).default("EVERYONE") }).prefault({}),
  /** Online orders left unpaid keep the customer's wallet money locked: after this long they are cancelled and the money goes back. */
  unpaidRelease: z.object({
    enabled: z.boolean().default(true),
    afterMinutes: z.number().int().min(15).max(1440).default(60),
  }).prefault({}),
  adminLimits: z.object({
    /** Largest single manual credit/debit per role. SUPER_ADMIN has no limit; MANAGER and VIEWER can't adjust. */
    adminMaxPaise: paise.default(500_000),
  }).prefault({}),
});

export type WalletConfig = z.infer<typeof WalletConfigSchema>;
export const parseWalletConfig = (raw: unknown): WalletConfig => lenient(WalletConfigSchema, raw);

export interface WalletSettings { enabled: boolean; label: string; description: string | null; config: WalletConfig }

export async function loadWalletSettings(prisma: Pick<PrismaClient, "paymentMethodConfig">): Promise<WalletSettings> {
  const row = await prisma.paymentMethodConfig.findUnique({ where: { code: "WALLET" }, select: { isEnabled: true, label: true, description: true, config: true } });
  return { enabled: !!row?.isEnabled, label: row?.label ?? "NutroPact Cash", description: row?.description ?? null, config: parseWalletConfig(row?.config) };
}
