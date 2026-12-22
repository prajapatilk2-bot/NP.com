import { Module } from "@nestjs/common";
import { InventoryModule } from "../inventory/inventory.module";
import { CheckoutModule } from "../checkout/checkout.module";
import { OrdersModule } from "../orders/orders.module";
import { PaymentsModule } from "../payments/payments.module";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { AutomationModule } from "../automation/automation.module";
import { ShippingAutomationService } from "./automation/shipping-automation.service";
import { CodConfirmationProcessor, NdrProcessor, ShippingPipelineProcessor, TrackingProcessor } from "./automation/shipping-queue.processor";
import { BinPackingService } from "./packaging/bin-packing.service";
import { PackagingService } from "./packaging/packaging.service";
import { ProviderFactory } from "./providers/provider.factory";
import { ShippingController, ShippingPublicController } from "./shipping.controller";
import { ShippingCoreModule } from "./shipping-core.module";
import { ShippingService } from "./shipping.service";
import { ShippingWebhookController } from "./webhook/shipping-webhook.controller";
import { SmsModule } from "../sms/sms.module";

@Module({
  imports: [ShippingCoreModule, CheckoutModule, OrdersModule, PaymentsModule, WhatsAppModule, SmsModule, InventoryModule, AutomationModule],
  controllers: [ShippingPublicController, ShippingController, ShippingWebhookController],
  providers: [ProviderFactory, BinPackingService, PackagingService, ShippingAutomationService, ShippingService, ShippingPipelineProcessor, CodConfirmationProcessor, TrackingProcessor, NdrProcessor],
  exports: [ShippingAutomationService],
})
export class ShippingModule {}
