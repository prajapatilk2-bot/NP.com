import { Module } from "@nestjs/common";
import { ConsentModule } from "../consent/consent.module";
import { AdminWhatsAppController, WhatsAppWebhookController } from "./whatsapp.controller";
import { WhatsAppConfigService } from "./whatsapp-config.service";
import { WhatsAppService } from "./whatsapp.service";

@Module({
  imports: [ConsentModule],
  controllers: [AdminWhatsAppController, WhatsAppWebhookController],
  providers: [WhatsAppConfigService, WhatsAppService],
  exports: [WhatsAppService, WhatsAppConfigService],
})
export class WhatsAppModule {}
