import { Injectable } from "@nestjs/common";
import { AdPlatform, Prisma, PrismaClient } from "@nutropact/database";
import { toJson } from "../../../common/utils/json.util";
import { scrub } from "../../integrations/integrations.util";

/** One platform campaign for one day, spend already converted to INR. campaignId is the PLATFORM's campaign id. */
export interface SpendRow { campaignId: string; name?: string | null; spend: Prisma.Decimal; impressions: number; clicks: number; raw: unknown }

export type SyncStatus = "ok" | "skipped" | "rate_limited";
export interface SyncOutcome { platform: AdPlatform; status: SyncStatus; rows: number; note?: string }

/** The platform said "slow down" (HTTP 429 or its own rate-limit code). Never retried inside one call — the next scheduled run picks it up. */
export class RateLimitedError extends Error {}
export class SpendHttpError extends Error { constructor(public readonly status: number, message: string) { super(message); } }

export const dayStr = (d: Date) => d.toISOString().slice(0, 10);
/** UTC midnight — the value stored in the @db.Date columns. */
export const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Test hook: base URLs may be overridden outside production only (the mock servers in scripts/). */
export const baseUrl = (envName: string, fallback: string) => (process.env.NODE_ENV !== "production" && process.env[envName]) || fallback;

/**
 * fetch with a timeout. Throws RateLimitedError on 429 and SpendHttpError (scrubbed, URL never included) otherwise.
 * `isRateLimited` lets a platform flag its own rate-limit payloads that arrive with HTTP 200 / 4xx.
 */
export async function httpJson(url: string, init: RequestInit = {}, isRateLimited?: (status: number, json: any) => boolean, timeoutMs = 20_000): Promise<any> {
  let res: Response;
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e) { throw new SpendHttpError(0, scrub(`network error: ${(e as Error).name === "TimeoutError" ? "timed out" : (e as Error).message}`)); }
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (res.status === 429 || isRateLimited?.(res.status, json)) throw new RateLimitedError(`HTTP ${res.status}`);
  if (!res.ok) throw new SpendHttpError(res.status, scrub(`HTTP ${res.status}: ${text.slice(0, 300)}`));
  return json;
}

const DEFAULT_CURRENCY: Record<string, "INR" | "USD"> = { META: "INR", GOOGLE: "INR", TIKTOK: "INR", PINTEREST: "USD" };
const FALLBACK_USD_INR = 84;

/** Converts platform-account-currency amounts to INR. Currency per platform and the USD→INR rate come from Settings (ads.*). */
@Injectable()
export class SpendCurrencyService {
  constructor(private readonly prisma: PrismaClient) {}

  /** `apiCurrency` (when the platform reports one, e.g. Meta's account_currency) wins over the setting. */
  async toInr(platform: AdPlatform, amount: Prisma.Decimal, apiCurrency?: string | null): Promise<Prisma.Decimal> {
    const rows = await this.prisma.settings.findMany({ where: { key: { in: ["ads.usd_inr_rate", `ads.currency_${platform.toLowerCase()}`] } }, select: { key: true, value: true } });
    const by = new Map(rows.map((r) => [r.key, r.value.trim()]));
    const currency = (apiCurrency || by.get(`ads.currency_${platform.toLowerCase()}`) || DEFAULT_CURRENCY[platform] || "INR").toUpperCase();
    if (currency === "INR") return amount;
    const rate = Number(by.get("ads.usd_inr_rate"));
    // Anything that is not INR is converted as if it were USD: a fixed rate from settings, 84 when unset (ASSUMPTION — set ads.usd_inr_rate for accuracy).
    return amount.mul(Number.isFinite(rate) && rate > 0 ? rate : FALLBACK_USD_INR);
  }
}

/** Replaces the day's rows for one platform atomically (Postgres treats NULLs in the unique key as distinct, so upsert cannot dedupe). */
export async function replaceDay(prisma: PrismaClient, date: Date, platform: AdPlatform, rows: SpendRow[]): Promise<number> {
  const d = utcDay(date);
  await prisma.$transaction([
    prisma.dailyAdSpend.deleteMany({ where: { date: d, platform } }),
    prisma.dailyAdSpend.createMany({ data: rows.map((r) => ({ date: d, platform, campaignId: r.campaignId, adSetId: null, spend: r.spend, impressions: r.impressions, clicks: r.clicks, platformRaw: toJson({ campaign_name: r.name ?? null, ...(r.raw as object) }) })) }),
  ]);
  return rows.length;
}

export const toInt = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
export const toDec = (v: unknown) => { try { const d = new Prisma.Decimal(String(v ?? 0)); return d.isFinite() && !d.isNeg() ? d : new Prisma.Decimal(0); } catch { return new Prisma.Decimal(0); } };
