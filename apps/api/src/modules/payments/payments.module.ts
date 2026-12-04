import { Module } from "@nestjs/common";
import { InventoryModule } from "../inventory/inventory.module";
import { AdminPaymentsController, PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { RazorpayService } from "./razorpay.service";

@Module({ imports: [InventoryModule], controllers: [PaymentsController, AdminPaymentsController], providers: [PaymentsService, RazorpayService], exports: [PaymentsService, RazorpayService] })
export class PaymentsModule {}
