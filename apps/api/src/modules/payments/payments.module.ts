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

@Module({ imports: [RecommendationsModule, AutomationModule, InventoryModule, AdvertisingModule, IntegrationsModule, ShippingCoreModule], controllers: [PaymentsController, AdminPaymentsController], providers: [PaymentsService, RazorpayService], exports: [PaymentsService, RazorpayService] })
export class PaymentsModule {}
