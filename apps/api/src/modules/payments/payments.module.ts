import { Module } from "@nestjs/common";
import { AdvertisingModule } from "../advertising/advertising.module";
import { InventoryModule } from "../inventory/inventory.module";
import { AdminPaymentsController, PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { RazorpayService } from "./razorpay.service";

@Module({ imports: [InventoryModule, AdvertisingModule], controllers: [PaymentsController, AdminPaymentsController], providers: [PaymentsService, RazorpayService], exports: [PaymentsService, RazorpayService] })
export class PaymentsModule {}
