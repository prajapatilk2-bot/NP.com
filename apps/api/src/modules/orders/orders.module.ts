import { RecommendationsModule } from "../recommendations/recommendations.module";
import { AutomationModule } from "../automation/automation.module";
import { IntegrationsModule } from "../integrations/integrations.module";
import { Module } from "@nestjs/common";
import { AdvertisingModule } from "../advertising/advertising.module";
import { AnalyticsModule } from "../analytics/analytics.module";
import { CartModule } from "../cart/cart.module";
import { CheckoutModule } from "../checkout/checkout.module";
import { CouponsModule } from "../coupons/coupons.module";
import { InventoryModule } from "../inventory/inventory.module";
import { PaymentsModule } from "../payments/payments.module";
import { ShippingCoreModule } from "../shipping/shipping-core.module";
import { AdminOrdersController, OrdersController, TokenOrderController } from "./orders.controller";
import { PromotionsModule } from "../promotions/promotions.module";
import { OrdersService } from "./orders.service";
import { WalletCoreModule } from "../wallet/wallet-core.module";

@Module({ imports: [RecommendationsModule, AutomationModule, IntegrationsModule, AdvertisingModule, AnalyticsModule, CartModule, InventoryModule, CouponsModule, PromotionsModule, PaymentsModule, ShippingCoreModule, CheckoutModule, WalletCoreModule], controllers: [OrdersController, AdminOrdersController, TokenOrderController], providers: [OrdersService], exports: [OrdersService] })
export class OrdersModule {}
