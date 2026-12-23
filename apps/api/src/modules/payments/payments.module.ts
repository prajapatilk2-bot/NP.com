import { RecommendationsModule } from "../recommendations/recommendations.module";
import { AutomationModule } from "../automation/automation.module";
import { IntegrationsModule } from "../integrations/integrations.module";
import { Module } from "@nestjs/common";
import { AdvertisingModule } from "../advertising/advertising.module";
import { InventoryModule } from "../inventory/inventory.module";
import { ShippingCoreModule } from "../shipping/shipping-core.module";
import { AdminPaymentsController, PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { RazorpayService } from "./razorpay.service";
import { CashfreeGateway } from "./gateways/cashfree.gateway";
import { CcavenueGateway } from "./gateways/ccavenue.gateway";
import { PaymentGatewayRegistry } from "./gateways/gateway.registry";
import { PayuGateway } from "./gateways/payu.gateway";
import { RazorpayGateway } from "./gateways/razorpay.gateway";
import { TokenPaymentService } from "./token-payment.service";
import { WalletCoreModule } from "../wallet/wallet-core.module";

@Module({ imports: [RecommendationsModule, AutomationModule, InventoryModule, AdvertisingModule, IntegrationsModule, ShippingCoreModule, WalletCoreModule], controllers: [PaymentsController, AdminPaymentsController], providers: [PaymentsService, RazorpayService, RazorpayGateway, CashfreeGateway, PayuGateway, CcavenueGateway, PaymentGatewayRegistry, TokenPaymentService], exports: [PaymentsService, RazorpayService, TokenPaymentService, PaymentGatewayRegistry] })
export class PaymentsModule {}
