import { Injectable } from "@nestjs/common";
import { RazorpayService } from "../razorpay.service";
import type { CheckoutMode, CreateGatewayOrderParams, CreateGatewayOrderResult, GatewayEvent, IPaymentGateway, RefundParams, RefundResult, ReturnResult, VerifyPaymentParams, VerifyPaymentResult } from "./gateway.types";
import { NOT_CONFIGURED_MESSAGE } from "./gateway.types";
import { ServiceUnavailableException } from "@nestjs/common";

/** Adapter over the existing RazorpayService — the Razorpay behaviour itself is unchanged. */
@Injectable()
export class RazorpayGateway implements IPaymentGateway {
  readonly id = "razorpay" as const;
  readonly label = "Razorpay";
  constructor(private readonly rzp: RazorpayService) {}

  getCheckoutMode(): CheckoutMode { return "sdk"; }
  isConfigured() { return this.rzp.isConfigured(); }
  async assertConfigured() {
    if (!(await this.rzp.isConfigured())) throw new ServiceUnavailableException(NOT_CONFIGURED_MESSAGE);
  }
  async publicKey() { return (await this.rzp.isConfigured()) ? await this.rzp.publicKeyId() : undefined; }

  async createOrder(p: CreateGatewayOrderParams): Promise<CreateGatewayOrderResult> {
    await this.assertConfigured();
    const o = await this.rzp.createOrder({ amountPaise: p.amount, currency: p.currency, receipt: p.orderId, notes: p.notes ?? {} });
    return { gatewayOrderId: o.id, checkoutData: { keyId: await this.rzp.publicKeyId(), amount: p.amount, currency: p.currency, orderId: o.id } };
  }

  async verifyPayment(p: VerifyPaymentParams): Promise<VerifyPaymentResult> {
    await this.assertConfigured();
    return { verified: await this.rzp.verifyCheckoutSignature(p.gatewayOrderId, p.gatewayPaymentId, p.signature), gatewayPaymentId: p.gatewayPaymentId };
  }

  async processRefund(p: RefundParams): Promise<RefundResult> {
    await this.assertConfigured();
    const r = await this.rzp.refund(p.gatewayPaymentId, { amountPaise: p.amount, notes: { ...(p.notes ?? {}), reason: p.reason.slice(0, 200) } });
    return { refundId: r.id, status: String(r.status) };
  }

  async verifyWebhook(rawBody: Buffer, signature: string) { return !!signature && (await this.rzp.verifyWebhookSignature(rawBody, signature)); }
  /** Razorpay events keep their dedicated handler in PaymentsService.handleWebhook (unchanged). */
  parseWebhook(): GatewayEvent[] { return []; }
  async parseReturn(): Promise<ReturnResult> { return { verified: false, paid: false, reason: "Razorpay uses the SDK callback (POST /payments/verify)" }; }
}
