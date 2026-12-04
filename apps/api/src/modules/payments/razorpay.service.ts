import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Razorpay from "razorpay";
import { hmacSha256, maskSecret, safeEqualHex } from "../../common/utils/crypto.util";

export const PROVIDER_NOT_CONFIGURED = "Payment provider not configured";

/** Razorpay SDK errors are plain objects: { statusCode, error: { code, description } }. */
function describe(e: unknown): string {
  const err = e as { statusCode?: number; error?: { code?: string; description?: string }; message?: string };
  return `${err?.statusCode ?? ""} ${err?.error?.code ?? ""} ${err?.error?.description ?? err?.message ?? "unknown error"}`.trim();
}

/** Thin wrapper around the Razorpay SDK. Secrets are never logged beyond their last 4 characters. */
@Injectable()
export class RazorpayService {
  private readonly logger = new Logger(RazorpayService.name);
  private client?: Razorpay;
  private readonly keyId?: string;
  private readonly keySecret?: string;
  private readonly webhookSecret?: string;

  constructor(config: ConfigService) {
    this.keyId = config.get<string>("razorpay.keyId");
    this.keySecret = config.get<string>("razorpay.keySecret");
    this.webhookSecret = config.get<string>("razorpay.webhookSecret");
    if (this.isConfigured()) this.logger.log(`Razorpay configured (key ${maskSecret(this.keyId)}, secret ${maskSecret(this.keySecret)})`);
    else this.logger.warn("Razorpay is not configured; payment endpoints will return 503");
  }

  isConfigured(): boolean {
    return !!this.keyId && !!this.keySecret;
  }

  get publicKeyId(): string {
    this.assertConfigured();
    return this.keyId as string;
  }

  assertConfigured(): void {
    if (!this.isConfigured()) throw new ServiceUnavailableException(PROVIDER_NOT_CONFIGURED);
  }

  assertWebhookConfigured(): string {
    if (!this.webhookSecret) throw new ServiceUnavailableException(PROVIDER_NOT_CONFIGURED);
    return this.webhookSecret;
  }

  private sdk(): Razorpay {
    this.assertConfigured();
    this.client ??= new Razorpay({ key_id: this.keyId as string, key_secret: this.keySecret as string });
    return this.client;
  }

  /** Checkout signature: HMAC_SHA256(razorpay_order_id|razorpay_payment_id, key_secret). */
  verifyCheckoutSignature(razorpayOrderId: string, razorpayPaymentId: string, signature: string): boolean {
    this.assertConfigured();
    return safeEqualHex(hmacSha256(this.keySecret as string, `${razorpayOrderId}|${razorpayPaymentId}`), signature);
  }

  verifyWebhookSignature(rawBody: Buffer | string, signature: string): boolean {
    const secret = this.assertWebhookConfigured();
    const body = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
    return safeEqualHex(hmacSha256(secret, body), signature);
  }

  async createOrder(p: { amountPaise: number; currency: string; receipt: string; notes: Record<string, string> }) {
    try {
      return await this.sdk().orders.create({ amount: p.amountPaise, currency: p.currency, receipt: p.receipt, notes: p.notes });
    } catch (e) {
      this.logger.error(`Razorpay order creation failed: ${describe(e)}`);
      throw new BadGatewayException("Payment provider error while creating the order");
    }
  }

  async refund(paymentId: string, p: { amountPaise: number; notes: Record<string, string> }) {
    try {
      return await this.sdk().payments.refund(paymentId, { amount: p.amountPaise, speed: "normal", notes: p.notes });
    } catch (e) {
      this.logger.error(`Razorpay refund failed for payment ${paymentId}: ${describe(e)}`);
      throw new BadGatewayException("Payment provider error while creating the refund");
    }
  }
}
