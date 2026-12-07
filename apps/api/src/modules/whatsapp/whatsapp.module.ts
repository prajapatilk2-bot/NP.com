import { Module } from "@nestjs/common";
import { ConsentModule } from "../consent/consent.module";
import { AdminWhatsAppController, WhatsAppWebhookController } from "./whatsapp.controller";
import { WhatsAppConfigService } from "./whatsapp-config.service";
import { WhatsAppService } from "./whatsapp.service";
import { AiSensyProvider } from "./providers/aisensy.provider";
import { InteraktProvider } from "./providers/interakt.provider";
import { MetaWhatsAppProvider } from "./providers/meta.provider";
import { WatiProvider } from "./providers/wati.provider";
import { WhatsAppProviderRegistry } from "./providers/whatsapp-provider.registry";

@Module({
  imports: [ConsentModule],
  controllers: [AdminWhatsAppController, WhatsAppWebhookController],
  providers: [WhatsAppConfigService, WhatsAppService, MetaWhatsAppProvider, AiSensyProvider, WatiProvider, InteraktProvider, WhatsAppProviderRegistry],
  exports: [WhatsAppService, WhatsAppConfigService, WhatsAppProviderRegistry],
})
export class WhatsAppModule {}
