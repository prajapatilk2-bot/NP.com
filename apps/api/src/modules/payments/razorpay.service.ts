import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "@nutropact/database";
import Razorpay from "razorpay";
import { hmacSha256, maskSecret, safeEqualHex } from "../../common/utils/crypto.util";

export const PROVIDER_NOT_CONFIGURED = "Payment provider not configured";

/** Razorpay SDK errors are plain objects: { statusCode, error: { code, description } }. */
function describe(e: unknown): string {
  const err = e as { statusCode?: number; error?: { code?: string; description?: string }; message?: string };
  return `${err?.statusCode ?? ""} ${err?.error?.code ?? ""} ${err?.error?.description ?? err?.message ?? "unknown error"}`.trim();
}

interface Credentials { keyId?: string; keySecret?: string; webhookSecret?: string }

/**
 * Thin wrapper around the Razorpay SDK. Credentials come from the Settings table (admin-editable, keys
 * `payment.razorpay_*`) and fall back to environment variables. They are re-read on every call so an admin change
 * takes effect without a restart. Secrets are never logged beyond their last 4 characters.
 */
@Injectable()
export class RazorpayService {
  private readonly logger = new Logger(RazorpayService.name);
  private client?: { fingerprint: string; sdk: Razorpay };
  private warnedUnconfigured = false;

  constructor(private readonly config: ConfigService, private readonly prisma: PrismaClient) {}

  /** Settings win over env vars; blank/unset values fall through. A DB failure falls back to env rather than failing. */
  private async credentials(): Promise<Credentials> {
    let rows: { key: string; value: string }[] = [];
    try {
      rows = await this.prisma.settings.findMany({ where: { key: { in: ["payment.razorpay_key_id", "payment.razorpay_key_secret", "payment.razorpay_webhook_secret"] } } });
    } catch (e) {
      this.logger.warn(`could not read payment settings, using environment: ${(e as Error).message}`);
    }
    const fromDb = (k: string) => rows.find((r) => r.key === k)?.value.trim() || undefined;
    return {
      keyId: fromDb("payment.razorpay_key_id") || this.config.get<string>("razorpay.keyId") || undefined,
      keySecret: fromDb("payment.razorpay_key_secret") || this.config.get<string>("razorpay.keySecret") || undefined,
      webhookSecret: fromDb("payment.razorpay_webhook_secret") || this.config.get<string>("razorpay.webhookSecret") || undefined,
    };
  }

  async isConfigured(): Promise<boolean> {
    const c = await this.credentials();
    return !!c.keyId && !!c.keySecret;
  }

  /** Throws 503 unless both key id and secret are available; returns them. */
  async requireConfigured(): Promise<{ keyId: string; keySecret: string }> {
    const c = await this.credentials();
    if (!c.keyId || !c.keySecret) {
      if (!this.warnedUnconfigured) { this.warnedUnconfigured = true; this.logger.warn("Razorpay is not configured (Settings or env); payment endpoints return 503"); }
      throw new ServiceUnavailableException(PROVIDER_NOT_CONFIGURED);
    }
    this.warnedUnconfigured = false;
    return { keyId: c.keyId, keySecret: c.keySecret };
  }

  async publicKeyId(): Promise<string> {
    return (await this.requireConfigured()).keyId;
  }

  async assertConfigured(): Promise<void> {
    await this.requireConfigured();
  }

  async assertWebhookConfigured(): Promise<string> {
    const { webhookSecret } = await this.credentials();
    if (!webhookSecret) throw new ServiceUnavailableException(PROVIDER_NOT_CONFIGURED);
    return webhookSecret;
  }

  private async sdk(): Promise<Razorpay> {
    const { keyId, keySecret } = await this.requireConfigured();
    const fingerprint = `${keyId}:${maskSecret(keySecret)}:${keySecret.length}`;
    if (this.client?.fingerprint !== fingerprint) {
      this.client = { fingerprint, sdk: new Razorpay({ key_id: keyId, key_secret: keySecret }) };
      this.logger.log(`Razorpay client (re)initialised (key ${maskSecret(keyId)}, secret ${maskSecret(keySecret)})`);
    }
    return this.client.sdk;
  }

  /** Checkout signature: HMAC_SHA256(razorpay_order_id|razorpay_payment_id, key_secret). */
  async verifyCheckoutSignature(razorpayOrderId: string, razorpayPaymentId: string, signature: string): Promise<boolean> {
    const { keySecret } = await this.requireConfigured();
    return safeEqualHex(hmacSha256(keySecret, `${razorpayOrderId}|${razorpayPaymentId}`), signature);
  }

  async verifyWebhookSignature(rawBody: Buffer | string, signature: string): Promise<boolean> {
    const secret = await this.assertWebhookConfigured();
    const body = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
    return safeEqualHex(hmacSha256(secret, body), signature);
  }

  async createOrder(p: { amountPaise: number; currency: string; receipt: string; notes: Record<string, string> }) {
    try {
      return await (await this.sdk()).orders.create({ amount: p.amountPaise, currency: p.currency, receipt: p.receipt, notes: p.notes });
    } catch (e) {
      this.logger.error(`Razorpay order creation failed: ${describe(e)}`);
      throw new BadGatewayException("Payment provider error while creating the order");
    }
  }

  async refund(paymentId: string, p: { amountPaise: number; notes: Record<string, string> }) {
    try {
      return await (await this.sdk()).payments.refund(paymentId, { amount: p.amountPaise, speed: "normal", notes: p.notes });
    } catch (e) {
      this.logger.error(`Razorpay refund failed for payment ${paymentId}: ${describe(e)}`);
      throw new BadGatewayException("Payment provider error while creating the refund");
    }
  }
}
