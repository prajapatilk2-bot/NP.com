import { Injectable } from "@nestjs/common";
import { PaymentProvider } from "@nutropact/database";
import { PAYMENT_GATEWAYS, type PaymentGatewayId } from "../../../common/providers/provider-keys";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { CashfreeGateway } from "./cashfree.gateway";
import { CcavenueGateway } from "./ccavenue.gateway";
import type { IPaymentGateway } from "./gateway.types";
import { PayuGateway } from "./payu.gateway";
import { RazorpayGateway } from "./razorpay.gateway";

const PROVIDER_OF: Record<PaymentGatewayId, PaymentProvider> = { razorpay: PaymentProvider.RAZORPAY, cashfree: PaymentProvider.CASHFREE, payu: PaymentProvider.PAYU, ccavenue: PaymentProvider.CCAVENUE };

/** Resolves the gateway to use. Switching is instant: it just reads Settings "payment.active_gateway" (default "razorpay"). */
@Injectable()
export class PaymentGatewayRegistry {
  private readonly all: Record<PaymentGatewayId, IPaymentGateway>;
  constructor(private readonly cfg: ProviderSettingsService, razorpay: RazorpayGateway, cashfree: CashfreeGateway, payu: PayuGateway, ccavenue: CcavenueGateway) {
    this.all = { razorpay, cashfree, payu, ccavenue };
  }

  list(): IPaymentGateway[] { return PAYMENT_GATEWAYS.map((id) => this.all[id]); }
  get(id: PaymentGatewayId): IPaymentGateway { return this.all[id]; }
  activeId(): Promise<PaymentGatewayId> { return this.cfg.selector("payment.active_gateway", PAYMENT_GATEWAYS, "razorpay"); }
  async active(): Promise<IPaymentGateway> { return this.all[await this.activeId()]; }
  async fallbackId(): Promise<PaymentGatewayId | null> {
    const id = await this.cfg.selector("payment.fallback_gateway", [...PAYMENT_GATEWAYS, "none"] as const, "none");
    return id === "none" || id === (await this.activeId()) ? null : id;
  }
  /**
   * Gateways to try, in order: the active one, then the fallback (if set and different). Unconfigured gateways are skipped,
   * but if none is configured the active one is still returned so the caller raises the usual "not configured" 503.
   */
  async candidates(): Promise<IPaymentGateway[]> {
    const ids = [await this.activeId(), await this.fallbackId()].filter((x): x is PaymentGatewayId => !!x);
    const configured: IPaymentGateway[] = [];
    for (const id of ids) if (await this.all[id].isConfigured()) configured.push(this.all[id]);
    return configured.length ? configured : [this.all[ids[0]!]];
  }
  providerOf(id: PaymentGatewayId): PaymentProvider { return PROVIDER_OF[id]; }
  /** The gateway that actually took a payment (NOT necessarily the one that is active now). */
  forProvider(provider: PaymentProvider): IPaymentGateway | null {
    const id = (Object.keys(PROVIDER_OF) as PaymentGatewayId[]).find((k) => PROVIDER_OF[k] === provider);
    return id ? this.all[id] : null;
  }

  async info() {
    const g = await this.active();
    return { gateway: g.id, mode: g.getCheckoutMode(), ...(await g.publicKey().then((k) => (k ? { publicKey: k } : {}))) };
  }
}
