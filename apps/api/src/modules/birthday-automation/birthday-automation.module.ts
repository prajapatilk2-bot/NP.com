import { BullModule } from "@nestjs/bull";
import { Module } from "@nestjs/common";
import { SmsModule } from "../sms/sms.module";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { WalletCoreModule } from "../wallet/wallet-core.module";
import { AdminBirthdayController, PublicBirthdayController } from "./birthday-automation.controller";
import { BIRTHDAY_QUEUE, BirthdayAutomationService, BirthdayQueueProcessor } from "./birthday-automation.service";

@Module({
  imports: [
    BullModule.registerQueue({ name: BIRTHDAY_QUEUE }),
    WhatsAppModule,
    SmsModule,
    WalletCoreModule,
  ],
  controllers: [AdminBirthdayController, PublicBirthdayController],
  providers: [BirthdayAutomationService, BirthdayQueueProcessor],
  exports: [BirthdayAutomationService],
})
export class BirthdayAutomationModule {}
