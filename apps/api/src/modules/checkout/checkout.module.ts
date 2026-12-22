import { Module } from "@nestjs/common";
import { PaymentsModule } from "../payments/payments.module";
import { AdminPaymentsDeliveryController, CheckoutController } from "./checkout.controller";
import { PaymentMethodsService } from "./payment-methods.service";
import { PricingService } from "./pricing.service";

@Module({ imports: [PaymentsModule], controllers: [CheckoutController, AdminPaymentsDeliveryController], providers: [PricingService, PaymentMethodsService], exports: [PricingService, PaymentMethodsService] })
export class CheckoutModule {}
