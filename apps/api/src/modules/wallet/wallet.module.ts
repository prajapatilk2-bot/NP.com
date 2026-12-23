import { BullModule } from "@nestjs/bull";
import { Module } from "@nestjs/common";
import { CheckoutModule } from "../checkout/checkout.module";
import { OrdersModule } from "../orders/orders.module";
import { PaymentsModule } from "../payments/payments.module";
import { WalletCoreModule } from "./wallet-core.module";
import { AdminCustomerWalletController, AdminWalletController, WalletController } from "./wallet.controller";
import { WALLET_QUEUE, WalletQueueProcessor, WalletRewardsService } from "./wallet-rewards.service";
import { WalletTopupService } from "./wallet-topup.service";
import { WalletService } from "./wallet.service";

/** NutroPact Cash: customer + admin API, top-ups, scheduled rewards/expiry. Balance changes live in WalletCoreModule. */
@Module({
  imports: [WalletCoreModule, PaymentsModule, CheckoutModule, OrdersModule, BullModule.registerQueue({ name: WALLET_QUEUE })],
  controllers: [WalletController, AdminWalletController, AdminCustomerWalletController],
  providers: [WalletService, WalletTopupService, WalletRewardsService, WalletQueueProcessor],
  exports: [WalletService],
})
export class WalletModule {}
